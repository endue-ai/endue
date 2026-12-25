import { describe, expect, it } from "vitest";
import { islandDesk, row, task } from "./fixtures";
import { mountIslands, take } from "./mount";
import { ISLANDS_ON } from "./settings";

// Her work's windows gather in an island beside the person's (ADR 0800), on the real window
// manager: what appears while her tool is at its app goes to the island's region, one screen to
// the right, and the person's window keeps the keys.
const REGION = { x: 76 + 1440 + 160, y: 72 };
const FIRST = { x: REGION.x + 240 + 24, y: REGION.y + 12 };

describe("a window her tool's app opens", () => {
  it("goes to its line's island beside the person's view, and the person's window keeps the keys", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.mail")]));
    await d.open("endue.mail");
    await d.settle();
    const { islands, focused } = d.store.get();
    expect(islands.owned["endue.mail"]).toMatchObject({ line: 1 });
    expect(islands.places[1]).toMatchObject({ slot: 1, x: REGION.x, y: REGION.y, w: 1288, h: 716 });
    expect(d.at("endue.mail")).toEqual({ ...FIRST, w: 960, h: 640 });
    expect(d.at("notes")).toEqual({ x: 200, y: 200, w: 400, h: 300 });
    expect(focused).toBe("notes");
  });

  it("gives the keys back to an island's window the person was using", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.mail")]));
    await d.open("endue.mail");
    await d.settle();
    // The person goes to work in the island's window; her tool then opens another.
    await d.wm.edit([{ op: "focus", window: "endue.mail" }]);
    await d.settle();
    d.tasks(task(1, [row("endue.mail", "done"), row("endue.files")]));
    await d.open("endue.files");
    await d.settle();
    expect(d.store.get().islands.owned["endue.files"]).toMatchObject({ line: 1 });
    expect(d.store.get().focused).toBe("endue.mail");
  });

  it("is still her work's when the app answered a moment before its window was laid out", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.mail")]));
    d.clock.advance(400);
    d.tasks(task(1, [row("endue.mail", "done")]));
    d.clock.advance(900);
    await d.open("endue.mail");
    await d.settle();
    expect(d.store.get().islands.owned["endue.mail"]).toMatchObject({ line: 1 });
  });

  it("is the person's when she is not at its app, or was long ago", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.mail", "done")]));
    d.clock.advance(2_000);
    await d.open("endue.mail");
    await d.open("endue.calendar");
    await d.settle();
    expect(d.store.get().islands.owned).toEqual({});
    expect(d.at("endue.mail")).toEqual({ x: 200, y: 200, w: 400, h: 300 });
    expect(d.store.get().focused).toBe("endue.calendar");
  });

  it("is the person's when she opens it for them with an open tool", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.mail")], { shows: 1 }));
    await d.open("endue.mail");
    await d.settle();
    expect(d.store.get().islands.owned).toEqual({});
    expect(d.store.get().focused).toBe("endue.mail");
  });

  it("is the person's when it floats, fills a part of the app or is pinned", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.mail"), row("endue.calendar"), row("endue.files")]));
    await d.open("endue.mail", { floating: true });
    await d.open("endue.calendar", { pinned: true });
    await d.open("endue.files", { fill: "left", restore: { x: 0, y: 0, w: 400, h: 300 } });
    await d.settle();
    expect(d.store.get().islands.owned).toEqual({});
  });

  it("stays where it opens while the islands are off", async () => {
    const d = await islandDesk();
    d.settings.set(ISLANDS_ON, false);
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.mail")]));
    await d.open("endue.mail");
    await d.settle();
    expect(d.store.get().islands.owned).toEqual({});
  });
});

describe("an island's windows", () => {
  it("stand side by side as more open, and close up when one closes", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.mail"), row("endue.calendar")]));
    await d.open("endue.mail");
    await d.open("endue.calendar");
    await d.settle();
    expect(d.at("endue.mail")).toEqual({ ...FIRST, w: 500, h: 692 });
    expect(d.at("endue.calendar")).toEqual({ ...FIRST, x: FIRST.x + 512, w: 500, h: 692 });
    await d.wm.edit([{ op: "close-window", id: "endue.mail" }]);
    await d.settle();
    expect(d.store.get().islands.owned["endue.mail"]).toBeUndefined();
    expect(d.at("endue.calendar")).toEqual({ ...FIRST, w: 960, h: 640 });
  });

  it("put the one that waits for the person first, in the largest place", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    const steps = [row("endue.mail"), row("endue.calendar"), row("endue.files")];
    d.tasks(task(1, steps));
    for (const s of steps) await d.open(s.name);
    await d.settle();
    expect(d.at("endue.mail")).toMatchObject({ ...FIRST, w: 600 });
    d.tasks(task(1, [steps[0], steps[1], row("endue.files", "needs")] as typeof steps));
    await d.settle();
    expect(d.at("endue.files")).toMatchObject({ ...FIRST, w: 600 });
    expect(d.at("endue.mail")).toMatchObject({ x: FIRST.x + 612, y: FIRST.y, w: 400 });
  });

  it("leave a window the person moved where they put it", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.mail"), row("endue.calendar")]));
    await d.open("endue.mail");
    await d.settle();
    const moved = { id: "endue.mail", x: 2000, y: 300, w: 420, h: 320 };
    await d.wm.edit([{ op: "set-geometry", geometry: moved }]);
    await d.settle();
    expect(d.store.get().islands.owned["endue.mail"]).toMatchObject({ moved: true });
    await d.open("endue.calendar");
    await d.settle();
    expect(d.at("endue.mail")).toEqual({ x: 2000, y: 300, w: 420, h: 320 });
    expect(d.at("endue.calendar")).toEqual({ ...FIRST, w: 960, h: 640 });
  });

  it("of a second line stand in the next island along", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.mail")]), task(2, [row("endue.calendar")]));
    await d.open("endue.mail");
    await d.open("endue.calendar");
    await d.settle();
    const { places } = d.store.get().islands;
    expect(places[1]?.slot).toBe(1);
    expect(places[2]).toMatchObject({ slot: 2, x: 76 + 2 * 1600 });
    expect(d.at("endue.calendar")?.x).toBe(76 + 2 * 1600 + 264);
  });

  it("are ordinary windows again once the task list lets their line go, and the row starts anew", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.mail")]));
    await d.open("endue.mail");
    await d.settle();
    d.tasks();
    await d.settle();
    expect(d.store.get().islands).toMatchObject({ owned: {}, places: {}, base: null });
    expect(d.at("endue.mail")).toEqual({ ...FIRST, w: 960, h: 640 });
  });

  it("take in a window handed to them", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.mail")]));
    await d.open("local:claude");
    await d.settle();
    expect(d.store.get().islands.owned).toEqual({});
    take(d.store, "local:claude", 1);
    await d.settle();
    expect(d.at("local:claude")).toEqual({ ...FIRST, w: 960, h: 640 });
  });
});
