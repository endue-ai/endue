// desk.windows.pop-out and desk.windows.dock (issue 235) on the bridge stub's core over desk-wm as
// WebAssembly: a window of one app leaves the canvas and comes back to its place, the window in
// use when none is named; a split window, one on another desktop and a dock of a window not out
// are refused with the desk's words.
import { BridgeClient, browserStub, stubCommands } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { Commands } from "../commands";
import type { DesktopId, SurfacePlacement } from "../modes/types";
import { type Ctx, windowsOf } from "../shell/actions";
import { Store, sampleState } from "../shell/state";
import { testWindowManager } from "../wm/testing";
import type { Edit } from "../wm/types";
import { takeDesk } from "../wm/view";
import { CLOSE, defineArrangeCommands, FOCUS } from "./commands";
import { DOCK, defineOutCommands, outIds, POP_OUT, poppable } from "./out";

const epoch = Date.parse("2026-11-14T09:00:00.000Z");

const at = (id: string, x: number, y: number, more: Partial<SurfacePlacement> = {}) => ({
  id,
  app: `endue.${id}`,
  x,
  y,
  w: 400,
  h: 300,
  pinned: false,
  ...more,
});
const place = (desktop: DesktopId, placement: SurfacePlacement): Edit => ({
  op: "place",
  desktop,
  placement,
});

async function desk() {
  const registry = stubCommands((event) => stub.emit(event));
  const stub = browserStub({ ...registry.handlers });
  const commands = new Commands(new BridgeClient(stub));
  const store = new Store(sampleState("en", epoch));
  const wm = testWindowManager();
  wm.connect((published) => takeDesk(store, published));
  const split = {
    kind: "split" as const,
    id: "s1",
    dir: "row" as const,
    ratio: 0.5,
    a: { kind: "view" as const, id: "p1", view: "notes" },
    b: { kind: "view" as const, id: "p2", view: "app:endue.mail" },
  };
  await wm.edit([
    place("1", at("notes", 300, 200)),
    place("1", at("split", 800, 200, { panes: split })),
    place("2", at("tomorrow", 700, 300)),
    { op: "focus", window: "notes" },
  ]);
  const asked: string[] = [];
  const mayGo = (why: string, what: { apps: string[] }) => {
    asked.push(`${why} ${what.apps.join(",")}`);
    return Promise.resolve(true);
  };
  // What each app kept before its window moved, and whether the window was out by then.
  const kept: string[] = [];
  const keep = (app: string) => {
    const out = [...outIds(store.get())].length > 0;
    kept.push(`${app} ${out ? "out" : "on the canvas"}`);
    return Promise.resolve();
  };
  const runtime = { commands, buffers: { mayGo }, shortcuts: { focused: null }, apps: { keep } };
  const ctx = { store, wm, runtime } as unknown as Ctx;
  defineOutCommands(ctx);
  defineArrangeCommands(ctx);
  await commands.settled();
  return { store, commands, asked, kept, wm };
}

const here = (store: Store) => windowsOf(store.get()).map((p) => p.id);

describe("desk.windows.pop-out and desk.windows.dock", () => {
  it("take a window of one app off the canvas and back to its place", async () => {
    const { commands, store, kept } = await desk();
    expect(poppable(store.get(), "notes")).toBe(true);
    expect(await commands.run(POP_OUT, {})).toEqual({ window: "notes" });
    expect(here(store)).not.toContain("notes");
    expect([...outIds(store.get())]).toEqual(["notes"]);
    const out = store.get().wm.layouts["1"]?.surfaces.find((p) => p.id === "notes");
    expect(out?.out).toEqual({ x: 0, y: 0, w: 400, h: 300 });
    expect(await commands.run(DOCK, { window: "notes" })).toEqual({ window: "notes" });
    expect(here(store)).toContain("notes");
    const back = windowsOf(store.get()).find((p) => p.id === "notes");
    expect([back?.x, back?.y, back?.out]).toEqual([300, 200, undefined]);
    expect(store.get().focused).toBe("notes");
    // Its page loads again each time: the app kept its state first, before the window moved.
    expect(kept).toEqual(["endue.notes on the canvas", "endue.notes out"]);
  });

  it("take a window of tabs out with the tab it shows, whatever its app", async () => {
    const { commands, store, kept, wm } = await desk();
    const tabs = [
      { id: "p1", view: "app:endue.terminal" },
      { id: "p2", view: "app:endue.terminal@2" },
    ];
    await wm.edit([
      { op: "adopt", id: "endue.terminal", title: "Terminal" },
      { op: "adopt", id: "endue.terminal@2", title: "Terminal" },
      place("1", at("terminal", 100, 500, { app: "endue.terminal", tabs, tab: "p2" })),
      { op: "focus", window: "terminal", tab: "p2" },
    ]);
    expect(poppable(store.get(), "terminal")).toBe(true);
    expect(await commands.run(POP_OUT, { window: "terminal" })).toEqual({ window: "terminal" });
    const out = store.get().wm.layouts["1"]?.surfaces.find((p) => p.id === "terminal");
    expect(out?.tabs?.map((t) => t.view)).toEqual(["app:endue.terminal@2"]);
    // Its other tab stays where the window was, in a window of its own.
    const left = windowsOf(store.get()).filter((p) => p.id !== "notes" && p.id !== "split");
    expect(left.map((p) => [p.tabs?.map((t) => t.view), p.x, p.y])).toEqual([
      [["app:endue.terminal"], 100, 500],
    ]);
    // The page that moves is the tab's: its app kept its state first.
    expect(kept).toEqual(["endue.terminal@2 on the canvas"]);
  });

  it("refuse a window of the desk's own view, one on another desktop and a dock of one not out", async () => {
    const { commands, store } = await desk();
    expect(poppable(store.get(), "split")).toBe(false);
    await expect(commands.run(POP_OUT, { window: "split" })).rejects.toThrow(/shows an app/);
    await expect(commands.run(POP_OUT, { window: "tomorrow" })).rejects.toThrow(
      /not on this desktop/,
    );
    await expect(commands.run(DOCK, { window: "notes" })).rejects.toThrow(/not popped out/);
    await expect(commands.run(DOCK, {})).rejects.toThrow(/say which/);
    expect(outIds(store.get()).size).toBe(0);
  });

  it("closes a window out of the canvas as desk.windows.close closes any, asking first", async () => {
    const { commands, store, asked } = await desk();
    await commands.run(POP_OUT, { window: "notes" });
    expect(await commands.run(CLOSE, { window: "notes" })).toEqual({
      window: "notes",
      closed: true,
    });
    expect(asked).toEqual(["close endue.notes"]);
    expect(outIds(store.get()).size).toBe(0);
    expect(here(store)).not.toContain("notes");
  });

  it("gives a window out of the canvas the focus without bringing it back (issue 235)", async () => {
    const { commands, store } = await desk();
    await commands.run(POP_OUT, { window: "notes" });
    await commands.run(FOCUS, { window: "split" });
    expect(store.get().focused).toBe("split");
    expect(await commands.run(FOCUS, { window: "notes" })).toEqual({ window: "notes" });
    expect(store.get().focused).toBe("notes");
    expect([...outIds(store.get())]).toEqual(["notes"]);
    expect(here(store)).not.toContain("notes");
  });

  it("shows an app whose window is out where it is, and opens no window for it (issue 239)", async () => {
    // What desk.display.show, desk.apps.open, desk.files.* and desk.buffers.show ask of the
    // window manager for an app's window (`showApp`, shell/windows.ts).
    const { commands, store, wm } = await desk();
    await wm.edit([{ op: "adopt", id: "endue.notes", title: "Notes" }]);
    await commands.run(POP_OUT, { window: "notes" });
    await commands.run(FOCUS, { window: "split" });
    const before = here(store);
    await wm.edit([{ op: "show-app", id: "endue.notes" }]);
    expect(store.get().focused).toBe("notes");
    expect(here(store)).toEqual(before);
    expect([...outIds(store.get())]).toEqual(["notes"]);
  });
});
