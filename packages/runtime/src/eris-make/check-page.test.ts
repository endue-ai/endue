// The check every page Eris makes runs first (#1937): it hears what goes wrong from its first
// script on, and once, a little after the page loaded, tells its parent (the desk) what it saw.
// Run here in a page of its own, whose `parent` is the desk's, as the shell's shim makes it.
// jsdom raises a script's error as a browser does, but has no security policy and does not raise
// unhandled rejections, so those two arrive as the events a browser would dispatch.
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { checkScript, PROBLEM_LONGEST, PROBLEMS_MOST } from "./check-page";

/** What these tests use of jsdom, which ships no types of its own. */
type PageWindow = Window & typeof globalThis;
interface Jsdom {
  JSDOM: new (html: string, options: Record<string, unknown>) => { window: PageWindow };
  VirtualConsole: new () => unknown;
}
const { JSDOM, VirtualConsole } = createRequire(import.meta.url)("jsdom") as Jsdom;

type Report = {
  type: string;
  problems: Array<{ kind: string; message: string; where?: string }>;
  blank: boolean;
};

const SETTLE = 5;

function page(body: string) {
  const reports: Report[] = [];
  const dom = new JSDOM(
    `<!doctype html><html><head>${checkScript(SETTLE)}</head><body>${body}</body></html>`,
    {
      runScripts: "dangerously",
      url: "https://local-x.app/index.html",
      virtualConsole: new VirtualConsole(),
      beforeParse(window: PageWindow) {
        const desk = { postMessage: (message: Report) => reports.push(message) };
        Object.defineProperty(window, "parent", { value: desk });
      },
    },
  );
  const reported = async () => {
    for (let n = 0; n < 100 && reports.length === 0; n += 1)
      await new Promise((resolve) => setTimeout(resolve, 5));
    return reports[0];
  };
  return { window: dom.window, reports, reported };
}

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("the check a page Eris makes runs first", () => {
  it("reports nothing wrong for a page with content and no errors, once, after it loaded", async () => {
    const p = page("<h1>Todo</h1><ul><li>Milk</li></ul>");
    expect(p.reports).toEqual([]);
    expect(await p.reported()).toEqual({ type: "desk:check", problems: [], blank: false });
    await later(SETTLE * 6);
    expect(p.reports).toHaveLength(1);
  });

  it("reports an uncaught error with its message and where it happened", async () => {
    const p = page("<p>Board</p>\n<script>\nnotDefined.add(1);\n</script>");
    const report = await p.reported();
    expect(report?.problems).toHaveLength(1);
    expect(report?.problems[0]).toMatchObject({ kind: "error" });
    expect(report?.problems[0]?.message).toMatch(/notDefined/);
    expect(report?.problems[0]?.where).toMatch(/^index\.html:\d+$/);
  });

  it("reports an unhandled rejection and a resource the security policy refused", async () => {
    const p = page("<p>Weather</p>");
    const { window } = p;
    const reason = new window.Error("the forecast did not load");
    const rejection = new window.PromiseRejectionEvent("unhandledrejection", {
      promise: Promise.resolve(),
      reason,
    });
    window.dispatchEvent(rejection);
    const refused = Object.assign(new window.Event("securitypolicyviolation"), {
      blockedURI: "https://api.example.com/forecast",
      effectiveDirective: "connect-src",
      violatedDirective: "connect-src",
    });
    window.dispatchEvent(refused);
    const report = await p.reported();
    expect(report?.problems).toEqual([
      { kind: "rejection", message: "the forecast did not load" },
      { kind: "refused", message: expect.stringContaining("https://api.example.com/forecast") },
    ]);
    expect(report?.problems[1]?.message).toContain("connect-src");
  });

  it("calls a page with no text and nothing drawn blank, and one that draws not", async () => {
    const empty = await page("<script>const x = 1;</script><style>p{}</style>  ").reported();
    expect(empty).toMatchObject({ problems: [], blank: true });
    for (const drawn of [
      "<canvas></canvas>",
      "<svg viewBox='0 0 4 4'></svg>",
      "<img src='data:,' alt=''>",
      "<button></button>",
      "<desk-universal-view></desk-universal-view>",
      "<div role='img'></div>",
    ]) {
      expect((await page(drawn).reported())?.blank, drawn).toBe(false);
    }
    // What a script draws once the page loaded counts too.
    const late = page(
      "<script>addEventListener('load', () => document.body.append('Hi'))</script>",
    );
    expect((await late.reported())?.blank).toBe(false);
  });

  it("keeps at most ten problems, each of at most 300 characters", async () => {
    const p = page("<p>Many</p>");
    for (let n = 0; n < PROBLEMS_MOST + 5; n += 1) {
      const error = new p.window.ErrorEvent("error", { message: `${n} ${"x".repeat(1000)}` });
      p.window.dispatchEvent(error);
    }
    const report = await p.reported();
    expect(PROBLEMS_MOST).toBe(10);
    expect(PROBLEM_LONGEST).toBe(300);
    expect(report?.problems).toHaveLength(PROBLEMS_MOST);
    for (const problem of report?.problems ?? [])
      expect(problem.message.length).toBeLessThanOrEqual(PROBLEM_LONGEST);
    expect(report?.problems[0]?.message.startsWith("0 x")).toBe(true);
  });
});
