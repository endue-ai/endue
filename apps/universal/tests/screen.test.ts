// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import type { ItemQuery, UniversalPage } from "../../../packages/bridge/src/index";
import { createClock, readsClock } from "../ui/clock.js";
import { createScreen } from "../ui/screen.js";
import { failureText } from "../ui/words.js";
import { messages, say } from "./harness";

// What desk.universal's page says when a source fails (07 #16: words, not "fs.read: not_found: …"),
// and a calendar paged to another day reading that day's entries, not today's.
const NOW = new Date(2026, 9, 30, 9).getTime(); // Friday 30 October 2026, 9 in the morning
const FILES = { permission: "fs:read" as const, paths: ["~/**"] };
const EVENTS = { permission: "data:read" as const, kinds: ["event" as const] };

/** A page like Today: a day's calendar over the clock, and a list that does not read it. */
const PAGE: UniversalPage = {
  id: "test.today",
  title: "Today",
  sections: [
    {
      title: "Schedule",
      type: "calendar",
      options: { range: "day" },
      source: {
        items: {
          kinds: ["event"],
          where: [
            { field: "start", op: "lt", value: "{tomorrow}" },
            { field: "end", op: "gt", value: "{today}" },
          ],
        },
      },
    },
    { title: "Missing", type: "list", source: { file: "~/nope/missing.yaml" } },
  ],
};

async function mount() {
  const queries: ItemQuery[] = [];
  const host = createTestHost({
    appId: "desk.universal",
    grants: [FILES, EVENTS],
    files: {},
    messages: messages(),
    handlers: {
      "data.query": ({ query }) => {
        queries.push(query);
        return { items: [], total: 0 };
      },
    },
  });
  const ctx = await defineUiApp({ mount() {} }, host.transport);
  await ctx.messages.ready;
  const page = document.createElement("main");
  document.body.append(page);
  const screen = createScreen(page, ctx, { now: () => NOW });
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await host.settle();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  const sections = () => [...page.querySelectorAll(".desk-universal-page > desk-universal-view")];
  /** The day {today} was filled with in the last query. */
  const today = () => String(queries.at(-1)?.where?.[1]?.value ?? "").slice(0, 10);
  return { host, page, screen, settle, sections, queries, today };
}

const range = (anchor: string) =>
  new CustomEvent("desk-range", {
    bubbles: true,
    composed: true,
    detail: { anchor, range: "day" },
  });

describe("desk.universal's page", () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it("says a source that fails in words, not the bridge's error", async () => {
    const m = await mount();
    m.screen.open(PAGE, { viewFor: { by: "desk" } });
    await m.settle();
    const missing = m.sections()[1];
    expect(missing?.getAttribute("state")).toBe("error");
    expect(missing?.getAttribute("message")).toBe(
      say("failure.noFile", { where: "~/nope/missing.yaml" }),
    );
  });

  it("a calendar paged to another day reads that day; Today reads the live clock again", async () => {
    const m = await mount();
    m.screen.open(PAGE, { viewFor: { by: "desk" } });
    await m.settle();
    expect(m.today()).toBe("2026-10-30");
    const reads = m.queries.length;

    m.sections()[0]?.dispatchEvent(range("2026-10-31"));
    await m.settle();
    expect(m.queries.length).toBeGreaterThan(reads);
    expect(m.today()).toBe("2026-10-31");
    expect(String(m.queries.at(-1)?.where?.[0]?.value).slice(0, 10)).toBe("2026-11-01");

    m.sections()[0]?.dispatchEvent(range("2026-10-30"));
    await m.settle();
    expect(m.today()).toBe("2026-10-30");

    // A view drawn again starts on the live clock.
    m.sections()[0]?.dispatchEvent(range("2026-10-29"));
    await m.settle();
    m.screen.close();
    m.screen.open(PAGE, { viewFor: { by: "desk" } });
    await m.settle();
    expect(m.today()).toBe("2026-10-30");
  });

  it("the clock moves only for views that read it, and only to a day", () => {
    expect(readsClock(PAGE)).toBe(true);
    expect(readsClock(PAGE.sections[1])).toBe(false);
    const clock = createClock(() => NOW);
    expect(clock.move("2026-10-30")).toBe(false);
    expect(clock.now()).toBe(NOW);
    expect(clock.move("next week")).toBe(false);
    expect(clock.move("2026-11-02")).toBe(true);
    expect(new Date(clock.now()).getDate()).toBe(2);
    clock.reset();
    expect(clock.now()).toBe(NOW);
  });

  it("says each kind of failure for a person", () => {
    const said = (error: unknown, source: Parameters<typeof failureText>[1]) =>
      failureText(error, source, say);
    const file = { file: "~/boards/launch.yaml" };
    const url = { url: "https://example.com/feed.yaml" };
    const bridge = (code: string) =>
      Object.assign(new Error(`fs.read: ${code}: No such file or directory (os error 2)`), {
        code,
      });
    const universal = (message: string) =>
      Object.assign(new Error(message), { name: "UniversalError" });
    expect(said(bridge("not_found"), file)).toBe(
      say("failure.noFile", { where: "~/boards/launch.yaml" }),
    );
    expect(said(bridge("io_error"), file)).toBe(
      say("failure.fileFailed", { where: "~/boards/launch.yaml" }),
    );
    expect(said(bridge("timeout"), url)).toBe(say("failure.timeout", { where: "example.com" }));
    expect(said(bridge("offline"), url)).toBe(say("failure.offline", { where: "example.com" }));
    expect(said(universal("404 from example.com"), url)).toBe(
      say("failure.status", { where: "example.com", status: "404" }),
    );
    expect(said(universal("Not YAML: bad indentation"), file)).toBe(
      say("failure.notYaml", { where: "~/boards/launch.yaml" }),
    );
    expect(said(universal("Not a universal data document: entries: missing"), file)).toBe(
      say("failure.noEntries", { where: "~/boards/launch.yaml" }),
    );
    expect(said(bridge("not_found"), { command: "example.feed.get" })).toBe(
      say("failure.appMissing"),
    );
    // No sentence carries a method, a code or the system's own words.
    for (const code of ["not_found", "io_error", "internal", "invalid_params"])
      expect(said(bridge(code), file)).not.toMatch(/fs\.read|_|os error/);
  });
});

describe("a view opened for another caller", () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it("runs its command source made for that caller, and the desk's own view as itself", async () => {
    const m = await mount();
    const view = {
      id: "eris.mail",
      type: "list" as const,
      source: { command: "example.mail.latest" },
    };
    m.screen.open(view, { onBehalfOf: "agent:mira", viewFor: { by: "agent:mira" } });
    await m.settle();
    const invoked = () =>
      m.host.calls
        .filter((c) => c.method === "cmd.invoke")
        .map((c) => (c.params as { onBehalfOf?: string }).onBehalfOf);
    expect(invoked()).toEqual(["agent:mira"]);
    m.screen.open({ ...view, id: "desk.mail" }, { viewFor: { id: "desk.mail" } });
    await m.settle();
    expect(invoked()).toEqual(["agent:mira", undefined]);
  });
});
