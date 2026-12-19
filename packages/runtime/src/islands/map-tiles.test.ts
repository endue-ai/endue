// The map of her work's islands (ADR 0804): the person's own work, then every island in the order
// they lie on the canvas, each with its windows to scale.
import { describe, expect, it } from "vitest";
import { islandDesk, row, task, tr } from "./fixtures";
import { goTo } from "./go";
import { HOME_TILE, mapOf } from "./map-tiles";
import { islandsOf } from "./model";
import { mountIslands } from "./mount";
import { windowArea } from "./place";

async function desk() {
  const d = await islandDesk();
  const end = mountIslands(d.ctx);
  const tiles = () => {
    const s = d.store.get();
    return mapOf(
      s,
      islandsOf(s, tr, d.clock.now(), (id) => id),
    );
  };
  return { ...d, end, tiles };
}

describe("the map of the islands", () => {
  it("is the person's own work alone while nothing works for them", async () => {
    const d = await desk();
    const [home, ...rest] = d.tiles();
    expect(rest).toEqual([]);
    expect(home).toMatchObject({ key: HOME_TILE, here: true });
    // The notes at 200, 200 (400 × 300) in the free area of a 1440 × 900 view.
    expect(home?.region).toEqual({ x: 76, y: 72, w: 1288, h: 716 });
    expect(home?.windows.map((w) => w.id)).toEqual(["notes"]);
    const notes = home?.windows[0];
    expect(notes?.x).toBeCloseTo(124 / 1288);
    expect(notes?.y).toBeCloseTo(128 / 716);
    expect(notes?.w).toBeCloseTo(400 / 1288);
    expect(notes?.h).toBeCloseTo(300 / 716);
    d.end();
  });

  it("lists every island after it in the order they lie, each with its own windows", async () => {
    const d = await desk();
    d.tasks(task(1, [row("browser")]), task(2, [row("mail")]));
    await d.open("browser");
    await d.settle();
    await d.open("mail");
    await d.settle();
    const tiles = d.tiles();
    expect(tiles.map((t) => t.key)).toEqual([HOME_TILE, 1, 2]);
    // The person's work keeps the notes only; each island its one window, whole in its room.
    expect(tiles[0]?.windows.map((w) => w.id)).toEqual(["notes"]);
    const places = d.store.get().islands.places;
    for (const [at, id] of [
      [1, "browser"],
      [2, "mail"],
    ] as const) {
      const tile = tiles[at];
      expect(tile?.island?.line).toBe(at);
      expect(tile?.region).toEqual(windowArea(places[at] as never));
      expect(tile?.windows.map((w) => w.id)).toEqual([id]);
      const w = tile?.windows[0];
      expect(w && w.x >= 0 && w.y >= 0 && w.x + w.w <= 1 && w.y + w.h <= 1).toBe(true);
    }
    expect(tiles.map((t) => t.here)).toEqual([true, false, false]);
    d.end();
  });

  it("lists the islands whose work ended after those at work, each part in the order they lie", async () => {
    const d = await desk();
    d.tasks(task(1, [row("browser")]), task(2, [row("mail")]));
    await d.open("browser");
    await d.settle();
    await d.open("mail");
    await d.settle();
    d.tasks(
      task(1, [row("browser", "done")], { state: "done", endedAt: d.clock.now() }),
      task(2, [row("mail")]),
    );
    await d.settle();
    expect(d.tiles().map((t) => t.key)).toEqual([HOME_TILE, 2, 1]);
    expect(d.tiles()[2]?.windows.map((w) => w.id)).toEqual(["browser"]);
    d.end();
  });

  it("marks the island the person went to, and keeps their own work where they came from", async () => {
    const d = await desk();
    d.tasks(task(1, [row("browser")]));
    await d.open("browser");
    await d.settle();
    await d.wm.edit([{ op: "pan", to: { x: -40, y: 10 } }]);
    await goTo(d.ctx, 1);
    const [home, island] = d.tiles();
    expect([home?.here, island?.here]).toEqual([false, true]);
    expect(home?.region).toEqual({ x: 116, y: 62, w: 1288, h: 716 });
    expect(home?.windows.map((w) => w.id)).toEqual(["notes"]);
    d.end();
  });

  it("gives an island with no window no region", async () => {
    const d = await desk();
    d.tasks(task(1, [row("agent:claude", "needs", { kind: "agent" })], { state: "waiting" }));
    await d.settle();
    const island = d.tiles()[1];
    expect(island?.island?.line).toBe(1);
    expect(island?.region).toBeUndefined();
    expect(island?.windows).toEqual([]);
    d.end();
  });

  it("cuts a window that reaches out of the view to the view", async () => {
    const d = await desk();
    await d.open("wide", { x: 1300, y: 700, w: 400, h: 300 });
    const wide = d.tiles()[0]?.windows.find((w) => w.id === "wide");
    expect(wide?.x).toBeCloseTo(1224 / 1288);
    expect((wide?.x ?? 0) + (wide?.w ?? 0)).toBeCloseTo(1);
    expect((wide?.y ?? 0) + (wide?.h ?? 0)).toBeCloseTo(1);
    d.end();
  });

  it("keeps the view the person sees when the canvas is drawn smaller", async () => {
    const d = await desk();
    await d.wm.edit([{ op: "zoom", to: 0.5 }]);
    await d.settle();
    // At 50% the free area shows twice as much of the canvas each way.
    expect(d.tiles()[0]?.region).toEqual({ x: 152, y: 144, w: 2576, h: 1432 });
    d.end();
  });
});
