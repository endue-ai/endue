// @vitest-environment jsdom
// desk.windows.body (ADR 0823) on the bridge stub's core over desk-wm as WebAssembly: where a
// window's app is drawn on the page, after bringing it into sight at 100% when asked; an app asks
// of its own windows only, and a window popped out or on another desktop is refused.
import { describe, expect, it } from "vitest";
import type { ShellCtx } from "../shell/context";
import { panOf } from "../shell/Pan";
import { zoomOf } from "../sweep/group";
import { BODY, type Body, defineBodyCommand, mayAsk, panToShow } from "./body";
import { windowDesk } from "./control-fixtures";

/** A ticker whose frames run at once and whose animations end at once. */
const ticker = {
  add(tick: (now: number) => unknown) {
    let on = true;
    queueMicrotask(function again() {
      if (on && tick(0) !== "idle") queueMicrotask(again);
    });
    tick(0);
    return () => {
      on = false;
    };
  },
  animate: async (_ms: number, _ease: unknown, update: (t: number) => void) => update(1),
};

async function desk() {
  const made = await windowDesk();
  const ctx = { ...made.ctx, ticker, reduced: () => true } as unknown as ShellCtx;
  defineBodyCommand(document.body, ctx);
  await made.commands.settled();
  return { ...made, ctx };
}

describe("desk.windows.body", () => {
  it("answers where the app is drawn, under the title bar, with the page's size", async () => {
    const { commands } = await desk();
    const body = (await commands.run(BODY, { window: "notes" })) as Body;
    expect(body).toMatchObject({ window: "notes", x: 301, y: 237, w: 398, h: 262, zoom: 1 });
    expect(body.page).toEqual({ w: window.innerWidth, h: window.innerHeight });
  });

  it("brings a window out of sight in, at 100%, before it answers", async () => {
    const { commands, store, wm } = await desk();
    await wm.edit([{ op: "zoom", to: 0.5 }]);
    await wm.edit([{ op: "pan", to: { x: -2000, y: 0 } }]);
    expect(zoomOf(store.get())).toBe(0.5);
    const body = (await commands.run(BODY, { window: "notes", sight: true })) as Body;
    expect(zoomOf(store.get())).toBe(1);
    const pan = panOf(store.get());
    expect(300 + pan.x).toBeGreaterThanOrEqual(0);
    expect(body.zoom).toBe(1);
    expect(body.x).toBeGreaterThanOrEqual(0);
  });

  it("refuses an app another app's window, a window on another desktop, and none at all", async () => {
    const { commands } = await desk();
    await expect(commands.run(BODY, { window: "tomorrow" })).rejects.toThrow(/not on this desktop/);
    await expect(commands.run(BODY, { window: 3 })).rejects.toThrow(/window's id/);
  });
});

describe("who may ask and how far the canvas moves", () => {
  it("lets the person, the desk and the window's own app ask", () => {
    expect(mayAsk(undefined, "endue.notes")).toBe(true);
    expect(mayAsk("desk", "endue.notes")).toBe(true);
    expect(mayAsk("endue.mac-windows", "endue.mac-windows@3")).toBe(true);
    expect(mayAsk("endue.mac-windows", "endue.mac-windows")).toBe(true);
    expect(mayAsk("endue.mac-windows", "endue.notes")).toBe(false);
  });

  it("moves the canvas only as far as the window needs, its top left first when too large", () => {
    const screen = { w: 1440, h: 900 };
    const pan = { x: 0, y: 0 };
    expect(panToShow({ x: 100, y: 100, w: 400, h: 300 }, pan, screen)).toEqual({ x: 0, y: 0 });
    expect(panToShow({ x: 1300, y: 100, w: 400, h: 300 }, pan, screen)).toEqual({ x: -260, y: 0 });
    expect(panToShow({ x: -50, y: 800, w: 400, h: 300 }, pan, screen)).toEqual({ x: 50, y: -200 });
    expect(panToShow({ x: 10, y: 10, w: 2000, h: 300 }, pan, screen)).toEqual({ x: -10, y: 0 });
  });
});
