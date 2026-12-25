// The dock's window, on stand-ins for the desk's commands: a further window of the app, floated and
// pinned, sized to its rows and never under the desk's smallest window, put back where the person
// left it; and the page that is the dock knows it is.
import { describe, expect, it } from "vitest";
import { isDock } from "../ui/dock/which.js";
import { createDockWindow, SMALLEST, sizeFor } from "../ui/dock/window.js";
import { fakeClock } from "./live-harness.js";

const APP = "endue.local-models";

/** The desk as far as the dock asks it: windows by key, where each is. */
function deskStandIn() {
  const ran: { name: string; args?: Record<string, unknown> }[] = [];
  const windows = new Map<string, { id: string; x: number; y: number; w: number; h: number }>();
  let next = 1;
  const run = async (name: string, args: Record<string, unknown> = {}) => {
    ran.push({ name, args });
    const id = String(args.window ?? "");
    const w = windows.get(id);
    if (name === "desk.apps.open") {
      const key = `${APP}@${++next}`;
      windows.set(key, { id: key, x: 40, y: 40, w: 600, h: 400 });
      return { window: key };
    }
    if (name === "desk.windows.list") return { windows: [...windows.values()] };
    if (name === "desk.windows.close") windows.delete(id);
    if (name === "desk.windows.resize" && w) Object.assign(w, { w: args.w, h: args.h });
    if (name === "desk.windows.move" && w) Object.assign(w, { x: args.x, y: args.y });
    return w;
  };
  return { ran, windows, run };
}

function dockOn(desk: ReturnType<typeof deskStandIn>) {
  let kept: Record<string, unknown> | undefined;
  const told: string[] = [];
  const dock = createDockWindow({
    appId: APP,
    run: desk.run,
    read: async () => kept,
    write: async (k) => {
      kept = JSON.parse(JSON.stringify(k));
    },
    tell: (key) => told.push(key),
    clock: { now: () => 1000 },
  });
  return { dock, told, kept: () => kept };
}

describe("the dock's window", () => {
  it("the dock is a further window of the app that floats itself and keeps its place", async () => {
    const desk = deskStandIn();
    const { dock, told, kept } = dockOn(desk);
    expect(await dock.toggle(2)).toEqual({ open: true });
    const key = dock.key();
    expect(key).toBe(`${APP}@2`);
    expect(told).toEqual([key]);
    expect(kept()).toMatchObject({ instance: key });
    const asked = desk.ran.filter((r) => r.name !== "desk.windows.list");
    expect(asked).toEqual([
      { name: "desk.apps.open", args: { app: APP, another: true } },
      { name: "desk.windows.float", args: { window: key, floating: true } },
      { name: "desk.windows.pin", args: { window: key, pinned: true } },
      { name: "desk.windows.resize", args: { window: key, ...sizeFor(2) } },
    ]);
    // Sized to its rows, never under the desk's smallest window; five rows at most, then it scrolls.
    for (const rows of [0, 1, 2, 5, 9]) {
      expect(sizeFor(rows).w).toBeGreaterThanOrEqual(SMALLEST.w);
      expect(sizeFor(rows).h).toBeGreaterThanOrEqual(SMALLEST.h);
    }
    expect(sizeFor(1).h).toBeLessThan(sizeFor(2).h);
    expect(sizeFor(9)).toEqual(sizeFor(5));

    // The person moves it; run again, it closes and keeps where it was.
    await desk.run("desk.windows.move", { window: key, x: 900, y: 64 });
    expect(await dock.toggle()).toEqual({ open: false });
    expect(desk.windows.has(String(key))).toBe(false);
    expect(kept()).toEqual({ place: { x: 900, y: 64 } });

    // Opened again, it goes back there.
    desk.ran.length = 0;
    expect(await dock.toggle(1)).toEqual({ open: true });
    const again = dock.key();
    expect(desk.ran.at(-1)).toEqual({
      name: "desk.windows.move",
      args: { window: again, x: 900, y: 64 },
    });
    expect(desk.windows.get(String(again))).toMatchObject({ x: 900, y: 64, ...sizeFor(1) });

    // Closed by the person with its window's own button, the command opens it again.
    desk.windows.delete(String(again));
    expect(await dock.toggle()).toEqual({ open: true });
  });

  it("the page whose instance is the dock's draws the dock, any other the window", async () => {
    const clock = fakeClock();
    const channel = {
      post() {},
      close() {},
      onmessage: null as ((e: MessageEvent) => void) | null,
    };
    const which = (instance: string, kept: Record<string, unknown> | undefined) =>
      isDock({ appId: APP, instance, read: async () => kept, channel, clock });
    // The app's first window never is.
    expect(await which(APP, { instance: APP })).toBe(false);
    // The window dock.json names is; another is not, and does not wait when no dock is being opened.
    expect(await which(`${APP}@2`, { instance: `${APP}@2` })).toBe(true);
    expect(await which(`${APP}@3`, { instance: `${APP}@2` })).toBe(false);
    // While a dock is being opened, a new window waits to be told it is the dock.
    const told = which(`${APP}@4`, { opening: clock.now() });
    await new Promise((r) => setTimeout(r, 0));
    channel.onmessage?.({ data: { dock: `${APP}@4` } } as MessageEvent);
    expect(await told).toBe(true);
    // Told nothing, it is the window once the wait is over.
    const untold = which(`${APP}@5`, { opening: clock.now() });
    await new Promise((r) => setTimeout(r, 0));
    clock.advance(2000);
    expect(await untold).toBe(false);
  });
});
