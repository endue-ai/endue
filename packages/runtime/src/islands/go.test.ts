// Going to an island and back (ADR 0800): a pan there on the desktop it lies on, the pan the
// person had to come back to, and the commands that say the same.
import { describe, expect, it } from "vitest";
import { windowInUse } from "../eris/visiting";
import { panOf } from "../shell/Pan";
import { Ticker } from "../shell/ticker";
import { islandDesk, row, task } from "./fixtures";
import { GLIDE_MS } from "./glide";
import { defineIslandCommands, goHome, goTo, HOME, leftIsland, openRow, putAway, SHOW } from "./go";
import { islandsOf } from "./model";
import { mountIslands } from "./mount";
import { panFor } from "./place";

/** A desk with one island: her task at the browser opened its window. */
async function withIsland() {
  const d = await islandDesk();
  const end = mountIslands(d.ctx);
  d.tasks(task(1, [row("browser")]));
  await d.open("browser");
  await d.settle();
  const place = d.store.get().islands.places[1];
  if (!place) throw new Error("no island");
  return { ...d, end, place };
}

describe("going to an island and back", () => {
  it("pans to the island and keeps where the person came from", async () => {
    const d = await withIsland();
    await d.wm.edit([{ op: "pan", to: { x: -40, y: 10 } }]);
    expect(await goTo(d.ctx, 1)).toBe(true);
    expect(panOf(d.store.get())).toEqual(panFor(d.place));
    expect(d.store.get().islands.away).toEqual({ line: 1, home: { x: -40, y: 10 } });
    // At the island, nothing was left.
    expect(leftIsland(d.store.get())).toBeUndefined();
    expect(await goHome(d.ctx)).toBe(true);
    expect(panOf(d.store.get())).toEqual({ x: -40, y: 10 });
    expect(d.store.get().islands.away).toBeNull();
    expect(await goHome(d.ctx), "already at their own work").toBe(false);
    d.end();
  });

  it("glides there, and keeps the way back only once it arrived", async () => {
    const d = await withIsland();
    const ctx = { ...d.ctx, ticker: new Ticker(d.clock), reduced: () => false };
    const frames = async (n: number) => {
      for (let i = 0; i < n; i++) {
        d.clock.advance(16);
        await d.settle();
      }
    };
    const whole = Math.ceil(GLIDE_MS / 16) + 2;
    const going = goTo(ctx, 1);
    await frames(4);
    // On the way: between the two, and not yet at the island.
    const there = panFor(d.place);
    expect(panOf(d.store.get()).x).toBeLessThan(0);
    expect(panOf(d.store.get()).x).toBeGreaterThan(there.x);
    expect(d.store.get().islands.away).toBeNull();
    await frames(whole);
    expect(await going).toBe(true);
    expect(panOf(d.store.get())).toEqual(there);
    expect(d.store.get().islands.away).toEqual({ line: 1, home: { x: 0, y: 0 } });
    // A hand that takes the canvas on the way back keeps it.
    const back = goHome(ctx);
    await frames(3);
    await d.wm.edit([{ op: "pan-by", by: { x: 0, y: 40 } }]);
    const held = panOf(d.store.get());
    await frames(whole);
    expect(await back).toBe(true);
    expect(panOf(d.store.get())).toEqual(held);
    expect(d.store.get().islands.away).toBeNull();
    d.end();
  });

  it("goes nowhere for a line with no place on the canvas", async () => {
    const d = await withIsland();
    expect(await goTo(d.ctx, 7)).toBe(false);
    expect(d.store.get().islands.away).toBeNull();
    d.end();
  });

  it("says the person left an island they panned away from by hand", async () => {
    const d = await withIsland();
    await goTo(d.ctx, 1);
    await d.wm.edit([{ op: "pan", to: { x: 0, y: 0 } }]);
    expect(leftIsland(d.store.get())?.away).toBeNull();
    d.end();
  });

  it("comes at 100% when the canvas was zoomed", async () => {
    const d = await withIsland();
    await d.wm.edit([{ op: "zoom", to: 0.5 }]);
    await goTo(d.ctx, 1);
    const s = d.store.get();
    expect(Object.values(s.zoom)[0] ?? 1).toBe(1);
    expect(panOf(s)).toEqual(panFor(d.place));
    d.end();
  });

  it("opens a row's window in the island: there, with the keys", async () => {
    const d = await withIsland();
    const [island] = islandsOf(d.store.get(), d.ctx.tr, d.clock.now());
    const browser = island?.rows.find((r) => r.windows.includes("browser"));
    if (!island || !browser) throw new Error("no row");
    await openRow(d.ctx, island, browser);
    const s = d.store.get();
    expect(panOf(s)).toEqual(panFor(d.place));
    expect(windowInUse(s)).toBe("browser");
    d.end();
  });

  it("puts an island away: its card goes and its windows are ordinary again", async () => {
    const d = await withIsland();
    putAway(d.ctx, 1);
    await d.settle();
    const s = d.store.get();
    expect(s.islands.gone).toEqual([1]);
    expect(s.islands.owned).toEqual({});
    expect(s.islands.places).toEqual({});
    expect(islandsOf(s, d.ctx.tr, d.clock.now())).toEqual([]);
    d.end();
  });

  it("runs the same as commands: show by the request's number, or the first island; home", async () => {
    const d = await withIsland();
    const off = defineIslandCommands(d.ctx);
    expect(await d.commands.run(SHOW, { island: 1 })).toEqual({ island: 1, windows: ["browser"] });
    expect(panOf(d.store.get())).toEqual(panFor(d.place));
    expect(await d.commands.run(HOME)).toEqual({ home: true });
    expect(panOf(d.store.get())).toEqual({ x: 0, y: 0 });
    await expect(d.commands.run(HOME)).rejects.toThrow("You are at your own work already");
    await expect(d.commands.run(SHOW, { island: 9 })).rejects.toThrow("no such work island");
    expect(await d.commands.run(SHOW)).toMatchObject({ island: 1 });
    off();
    expect(d.commands.has(SHOW)).toBe(false);
    d.end();
  });
});
