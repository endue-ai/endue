// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineUiApp, parseYaml } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHostOptions } from "../../../packages/app-sdk/src/testing/index";
import type { ViewFor, ViewGetResult } from "../../../packages/bridge/src/index";
import { createBuilder } from "../ui/builder.js";
import { openedFor } from "../ui/open.js";
import { createScreen } from "../ui/screen.js";
import { messages, say } from "./harness";

// Whom desk.universal's calls are made for (ADR 0948): a view opened by id as view.get answers it
// (an app's view names its app, so the core checks that app), any other as handed by its opener.

const DATA = "entries:\n  - { id: a, title: One }\n";
const WEEK = {
  id: "example.week",
  type: "list" as const,
  source: { file: "~/week.yaml" },
};
const SUPPLIED: ViewFor = { id: "example.week", app: "example.week" };

async function mount(options: Omit<TestHostOptions, "appId"> = {}) {
  const host = createTestHost({
    appId: "desk.universal",
    files: { "~/week.yaml": DATA },
    grants: [{ permission: "fs:read", paths: ["~/**"] }],
    messages: messages(),
    ...options,
  });
  const ctx = await defineUiApp({ mount() {} }, host.transport);
  await ctx.messages.ready;
  const page = document.createElement("main");
  document.body.append(page);
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await host.settle();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  /** The view each call for a view named. */
  const named = () =>
    host.calls
      .filter((call) => ["fs.read", "fs.list", "data.query", "cmd.invoke"].includes(call.method))
      .map((call) => (call.params as { view?: unknown }).view);
  return { host, ctx, page, settle, named };
}

describe("openedFor", () => {
  const io = (found: ViewGetResult) => ({
    parse: parseYaml,
    read: vi.fn(async () => "type: list\nsource: { data: { entries: [] } }\n"),
    find: vi.fn(async () => found),
  });

  it("names an app's view with its app and the person's by its id alone", async () => {
    const supplied = io({ view: WEEK, source: "app", app: "example.week" });
    expect(await openedFor({ id: "example.week" }, supplied, "agent:mira")).toEqual({
      view: WEEK,
      made: SUPPLIED,
    });
    const persons = io({ view: { ...WEEK, id: "my.week" }, source: "file" });
    expect((await openedFor({ id: "my.week" }, persons, "desk")).made).toEqual({ id: "my.week" });
    // A view by id reads no file of its own.
    expect(supplied.read).not.toHaveBeenCalled();
  });

  it("names a view passed inline, as data or a file as handed by its opener, the file read for it too", async () => {
    const files = io({ view: WEEK, source: "file" });
    const inline = await openedFor({ view: WEEK }, files, "example.hander");
    expect(inline.made).toEqual({ by: "example.hander" });
    expect((await openedFor({ data: { entries: [] } }, files, "desk")).made).toEqual({
      by: "desk",
    });
    await openedFor({ file: "~/v.yaml" }, files, "example.hander");
    expect(files.read).toHaveBeenCalledWith("~/v.yaml", { by: "example.hander" });
    // An inline view keeps its own id but is still the opener's, not a saved one.
    expect(files.find).not.toHaveBeenCalled();
  });

  it("refuses an id whose answer is not a universal view", async () => {
    const odd = io({
      view: { id: "x", type: "item", source: {} } as never,
      source: "app",
      app: "x",
    });
    await expect(openedFor({ id: "x" }, odd, "desk")).rejects.toThrow("not a universal view");
  });
});

describe("a view an app supplies", () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it("names its app on every call and says the app may not, with no Allow, when refused", async () => {
    const m = await mount({ refuse: { "fs.read": "permission_denied" } });
    const screen = createScreen(m.page, m.ctx);
    screen.open(WEEK, { viewFor: SUPPLIED });
    await m.settle();
    expect(m.named()).toEqual([SUPPLIED]);
    const notice = m.page.children[0] as HTMLElement;
    expect(notice.hidden).toBe(false);
    expect(notice.textContent).toContain(say("screen.supplied", { app: "example.week" }));
    expect(notice.querySelector("button")?.hidden).toBe(true);
    // The refused section says it is the app's refusal, not that the desk may not read it.
    const view = m.page.querySelector("desk-universal-view");
    expect(view?.getAttribute("state")).toBe("denied");
    expect(view?.getAttribute("message")).toBe(say("failure.supplied", { app: "example.week" }));
    // Its Allow would grant desk.universal, which is no help: nothing is asked.
    expect(m.host.calls.some((call) => call.method === "perm.request")).toBe(false);
    expect(screen.viewFor).toEqual(SUPPLIED);
  });

  it("a view opened again for another supplier is drawn again, not kept", async () => {
    const m = await mount();
    const screen = createScreen(m.page, m.ctx);
    const first = screen.open(WEEK, { viewFor: SUPPLIED });
    await m.settle();
    expect(screen.open(WEEK, { viewFor: SUPPLIED })).toBe(first);
    expect(screen.open(WEEK, { viewFor: { id: WEEK.id, app: "example.other" } })).not.toBe(first);
    // Saved as the person's over an app's view: drawn again, so its calls name the person's.
    const again = screen.open(WEEK, { viewFor: SUPPLIED });
    expect(screen.open(WEEK, { viewFor: { id: WEEK.id } })).not.toBe(again);
    await m.settle();
    expect(m.named().at(-1)).toEqual({ id: WEEK.id });
  });
});

describe("the builder", () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it("loads the source of the view it edits for whoever opened it", async () => {
    const m = await mount({ grants: [{ permission: "fs:read", paths: ["~/**"] }] });
    const builder = createBuilder(m.page, m.ctx, { saved() {}, cancelled() {} });
    await builder.start(WEEK, { view: { by: "agent:mira" }, onBehalfOf: "agent:mira" });
    await m.settle();
    expect(m.named()).toEqual([{ by: "agent:mira" }]);
  });
});
