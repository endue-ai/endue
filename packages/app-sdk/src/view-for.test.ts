import type { UniversalView, ViewFor, ViewGetResult } from "@endue-ai/bridge";
import { beforeEach, describe, expect, it } from "vitest";
// The universal view element and the small DOM it runs on in Node, from @endue-ai/ui's own tests.
import "../../ui/src/elements/test-dom";
import { defineElements } from "../../ui/src/elements/index";
import { reset } from "../../ui/src/elements/test-dom";
import { defineUiApp } from "./index";
import { createTestHost, type TestHostOptions } from "./testing/index";

// A view engine names the view on every call it makes for one (ADR 0948): the SDK carries it.

defineElements();

const WEEK: ViewFor = { id: "example.week", app: "example.week" };
/** The calls the core checks against a view's supplier. */
const VIEW_METHODS = new Set([
  "data.query",
  "data.get",
  "data.subscribe",
  "cmd.invoke",
  "fs.read",
  "fs.list",
  "net.fetch",
  "shell.open",
]);

async function mounted(options: Omit<TestHostOptions, "appId"> = {}) {
  // Any app: the SDK carries the view for whoever names it.
  const host = createTestHost({ appId: "example.viewer", ...options });
  const ctx = await defineUiApp({ mount() {} }, host.transport);
  return { host, ctx };
}

const flush = async (host: { settle(): Promise<void> }) => {
  for (let i = 0; i < 4; i++) {
    await host.settle();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

/** The view each recorded view call named, by method. */
const named = (host: { calls: ReadonlyArray<{ method: string; params?: unknown }> }) =>
  host.calls
    .filter((call) => VIEW_METHODS.has(call.method))
    .map((call) => [call.method, (call.params as { view?: unknown }).view] as const);

describe("ctx.views.find", () => {
  it("answers the view with where it comes from", async () => {
    const view = { id: "example.week", type: "list", source: { data: { entries: [] } } };
    const found = { view, source: "app", app: "example.week" } as ViewGetResult;
    const { ctx } = await mounted({ handlers: { "view.get": () => found } });
    expect(await ctx.views.find("example.week")).toEqual({
      view,
      source: "app",
      app: "example.week",
    });
  });
});

describe("a call made for a view", () => {
  beforeEach(reset);

  it("names it on data reads and command runs given one, and on nothing else", async () => {
    const { host, ctx } = await mounted({
      grants: [{ permission: "data:read" }, { permission: "cmd:invoke", ids: ["example.*"] }],
      commands: { "example.chat.show": () => ({}) },
    });
    await ctx.data.query({ kinds: ["event"] }, { view: WEEK });
    const off = await ctx.data.subscribe({ kinds: ["event"] }, () => {}, { view: WEEK });
    off();
    await ctx.commands.run("example.chat.show", {}, { view: WEEK });
    await ctx.data.query({ kinds: ["event"] });
    await ctx.commands.run("example.chat.show", {});
    expect(named(host)).toEqual([
      ["data.query", WEEK],
      ["data.subscribe", WEEK],
      ["cmd.invoke", WEEK],
      ["data.query", undefined],
      ["cmd.invoke", undefined],
    ]);
  });

  it("names it on every source, action, facet, key, move and send of a universal view", async () => {
    const { host, ctx } = await mounted({
      files: { "~/week.yaml": "entries:\n  - id: e1\n    title: Standup\n    column: todo\n" },
      grants: [
        { permission: "data:read" },
        { permission: "fs:read", paths: ["~/week.yaml"] },
        { permission: "cmd:invoke", ids: ["example.*"] },
      ],
      commands: {
        "example.week.log": () => ({ entries: [{ id: "c1", text: "hi" }] }),
        "example.week.open": () => ({}),
        "example.week.move": () => ({}),
        "example.week.say": () => ({}),
        "example.week.key": () => ({}),
        "example.week.facet": () => ({ value: 1 }),
      },
    });
    const board: UniversalView = {
      type: "kanban",
      source: { file: "~/week.yaml" },
      options: { groups: ["todo", "done"] },
      actions: [{ command: "example.week.open", args: { id: "{id}" } }],
      move: { command: "example.week.move", args: { id: "{id}" } },
      keys: [{ key: "r", command: "example.week.key" }],
      facets: [{ id: "f", title: "F", command: "example.week.facet", args: { id: "{id}" } }],
    };
    const handle = ctx.universal.open(document.body, board, { view: WEEK, onBehalfOf: "agent:x" });
    await flush(host);
    const entry = handle.data?.entries[0];
    handle.element.dispatchEvent(new CustomEvent("desk-select", { detail: { entry } }));
    handle.element.dispatchEvent(
      new CustomEvent("desk-command", { detail: { command: "example.week.key" } }),
    );
    handle.element.dispatchEvent(
      new CustomEvent("desk-move", { detail: { entry, from: "todo", to: "done" } }),
    );
    handle.element.dispatchEvent(
      new CustomEvent("desk-facets", { detail: { entries: [{ key: "e1", entry }] } }),
    );
    const chat = ctx.universal.open(
      document.body,
      {
        type: "chat",
        source: { command: "example.week.log" },
        send: { command: "example.week.say", args: { text: "{send.text}" } },
      },
      { view: WEEK },
    );
    await flush(host);
    chat.element.dispatchEvent(new CustomEvent("desk-send", { detail: { text: "Hello" } }));
    const items = ctx.universal.open(
      document.body,
      { type: "list", source: { items: { kinds: ["event"] } } },
      { view: WEEK },
    );
    const url = ctx.universal.open(
      document.body,
      { type: "list", source: { url: "https://example.com/week.json" } },
      { view: WEEK, onError: () => {} },
    );
    await flush(host);
    const calls = named(host);
    expect(new Set(calls.map(([method]) => method))).toEqual(
      new Set(["fs.read", "cmd.invoke", "data.query", "data.subscribe", "net.fetch"]),
    );
    for (const [method, view] of calls) expect(view, method).toEqual(WEEK);
    const ran = host.calls.filter((call) => call.method === "cmd.invoke");
    const commands = ran.map((call) => (call.params as { id: string }).id);
    for (const id of ["open", "key", "move", "facet", "log", "say"])
      expect(commands, id).toContain(`example.week.${id}`);
    for (const one of [handle, chat, items, url]) one.close();
  });

  it("names it on a load the engine asks for itself", async () => {
    const { host, ctx } = await mounted({ grants: [{ permission: "data:read" }] });
    await ctx.universal.load({ items: { kinds: ["event"] } }, { view: WEEK });
    await ctx.universal.load({ items: { kinds: ["event"] } });
    expect(named(host)).toEqual([
      ["data.query", WEEK],
      ["data.query", undefined],
    ]);
  });
});
