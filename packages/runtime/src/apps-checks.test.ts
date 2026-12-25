// What a page reports about itself after it loaded (#1937): the desk takes a report of the right
// shape from a frame it holds, under the frame's app, and hands it to whoever listens (Eris's app
// tools); anything else is dropped. The page's words are capped as the page caps them.
import { type AppInfo, BridgeClient, browserStub } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { AppHost } from "./apps";
import { type PageCheck, PageChecks, pageCheckOf } from "./apps-checks";

const BOARD: AppInfo = {
  id: "local.board",
  status: "ready",
  enabled: true,
  builtIn: false,
  revision: 1,
  manifest: {
    id: "local.board",
    version: "0.1.0",
    kind: "ui",
    entry: "index.html",
    surfaces: [{ id: "main", title: "Board", placement: "center" }],
  },
} as AppInfo;

const REPORT = {
  type: "desk:check",
  problems: [{ kind: "error", message: "x is not defined", where: "index.html:12" }],
  blank: false,
};

describe("a page's report", () => {
  it("is taken in the shape the page sends, and nothing else is", () => {
    expect(pageCheckOf(REPORT)).toEqual({ problems: REPORT.problems, blank: false });
    expect(pageCheckOf({ type: "desk:check", problems: [], blank: true })).toEqual({
      problems: [],
      blank: true,
    });
    for (const other of [
      undefined,
      "desk:check",
      { type: "desk:ready" },
      { type: "desk:check" },
      { type: "desk:check", problems: "boom", blank: false },
      { type: "desk:check", problems: [], blank: "yes" },
    ])
      expect(pageCheckOf(other), JSON.stringify(other)).toBeUndefined();
  });

  it("keeps known kinds, at most ten problems and 300 characters of each", () => {
    const many = Array.from({ length: 14 }, (_, n) => ({
      kind: n % 2 ? "rejection" : "refused",
      message: `${n} ${"y".repeat(900)}`,
      where: "z".repeat(900),
    }));
    const odd = [{ kind: "shout", message: "hi" }, { kind: "error" }, 7];
    const check = pageCheckOf({ type: "desk:check", problems: [...odd, ...many], blank: false });
    expect(check?.problems).toHaveLength(10);
    expect(check?.problems[0]).toMatchObject({ kind: "refused" });
    for (const problem of check?.problems ?? []) {
      expect(problem.message.length).toBeLessThanOrEqual(300);
      expect((problem.where ?? "").length).toBeLessThanOrEqual(300);
    }
  });

  it("reaches every listener with the app's id, until a listener stops", () => {
    const checks = new PageChecks();
    const heard: Array<[string, PageCheck]> = [];
    const stop = checks.listen((app, check) => heard.push([app, check]));
    expect(checks.message("local.board", REPORT)).toBe(true);
    expect(checks.message("local.board", { type: "desk:ready" })).toBe(false);
    stop();
    checks.message("local.board", REPORT);
    expect(heard).toEqual([["local.board", { problems: REPORT.problems, blank: false }]]);
  });
});

describe("the desk hears a page's report", () => {
  async function host() {
    const stub = browserStub({
      "app.list": () => ({ apps: [BOARD] }),
      "cmd.register": () => ({}),
      "cmd.unregister": () => ({}),
    });
    let receive = (_event: MessageEvent) => {};
    const win = {
      addEventListener: (_type: string, listener: typeof receive) => {
        receive = listener;
      },
      removeEventListener() {},
    } as unknown as Window;
    const frame = { postMessage: vi.fn() } as unknown as Window;
    const apps = new AppHost(
      {
        bridge: new BridgeClient(stub),
        win,
        open: vi.fn(),
        close() {},
        reload() {},
        frame: () => frame,
      },
      { url: () => "about:blank" },
    );
    await apps.start();
    const from = (source: unknown, data: unknown) =>
      receive({ source, data } as unknown as MessageEvent);
    return { apps, frame, from };
  }

  it("from a frame it holds, under the frame's app; from anywhere else, not", async () => {
    const { apps, frame, from } = await host();
    const heard: string[] = [];
    const stop = apps.checks.listen((app) => heard.push(app));
    from({ postMessage() {} }, REPORT);
    expect(heard).toEqual([]);
    from(frame, REPORT);
    expect(heard).toEqual(["local.board"]);
    stop();
    apps.stop();
  });
});
