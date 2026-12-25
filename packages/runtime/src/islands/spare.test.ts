import { describe, expect, it } from "vitest";
import { islandDesk, row, task } from "./fixtures";
import { mountIslands } from "./mount";
import { DONE_WITH_MS, type Facts, hersOf, placesAt, usedUpAt } from "./spare";

// Which windows of an island her work is done with (ADR 0802): only one she only looked in, whose
// tasks ended, and which the person did not make theirs.
const ended = (key: number, at: number, steps = [row("endue.browser", "done")], more = {}) =>
  task(key, steps, { state: "done", endedAt: at, ...more });

async function desk() {
  const d = await islandDesk();
  mountIslands(d.ctx);
  d.tasks(task(1, [row("endue.browser")]));
  await d.open("endue.browser");
  await d.settle();
  /** The task that looked in the browser ended at 1000 on the desk's clock. */
  d.tasks(ended(1, 1_000));
  const facts: Facts = { unsaved: () => false };
  const at = (more: Partial<Facts> = {}) => {
    const s = d.store.get();
    const owned = s.islands.owned["endue.browser"];
    return owned && usedUpAt(s, "endue.browser", owned, { ...facts, ...more });
  };
  return { d, at };
}

describe("a window of an island her work is done with", () => {
  it("is used up a while after the task that worked in it ended", async () => {
    const { at } = await desk();
    expect(at()).toBe(1_000 + DONE_WITH_MS);
  });

  it("is not while its task goes on, though her call there is done: she may come back to it", async () => {
    const { d, at } = await desk();
    d.tasks(task(1, [row("endue.browser", "done"), row("endue.notes")]));
    expect(at()).toBeUndefined();
  });

  it("is not when the task or her work there failed or was stopped", async () => {
    const { d, at } = await desk();
    d.tasks(task(1, [row("endue.browser", "failed")], { state: "failed", endedAt: 1_000 }));
    expect(at()).toBeUndefined();
    d.tasks(task(1, [row("endue.browser", "done")], { state: "stopped", endedAt: 1_000 }));
    expect(at()).toBeUndefined();
  });

  it("is a result, and stays, when she made something there", async () => {
    const { d, at } = await desk();
    d.tasks(ended(1, 1_000, [row("endue.browser", "done", { made: true })]));
    expect(at()).toBeUndefined();
  });

  it("waits for a task that goes on from it in the line, even one that has not gone there", async () => {
    const { d, at } = await desk();
    d.tasks(ended(1, 1_000), task(2, [row("endue.notes")], { follows: 1 }));
    expect(at()).toBeUndefined();
    d.tasks(ended(1, 1_000), ended(2, 9_000, [row("endue.browser", "done")], { follows: 1 }));
    expect(at()).toBe(9_000 + DONE_WITH_MS);
  });

  it("does not wait for a part of the request that runs beside it in another app", async () => {
    const { d, at } = await desk();
    const part = (i: number) => ({ part: { of: 1, i } });
    d.tasks(
      task(1, [], { state: "done", endedAt: 500, parts: 2 }),
      ended(2, 1_000, [row("endue.browser", "done")], part(1)),
      task(3, [row("endue.notes")], part(2)),
    );
    expect(at()).toBe(1_000 + DONE_WITH_MS);
    // A part still at the same app keeps its windows.
    d.tasks(
      task(1, [], { state: "done", endedAt: 500, parts: 2 }),
      ended(2, 1_000, [row("endue.browser", "done")], part(1)),
      task(3, [row("endue.browser")], part(2)),
    );
    expect(at()).toBeUndefined();
  });

  it("is never used up once the person put the keys in it, moved it or pinned it", async () => {
    const { d, at } = await desk();
    await d.wm.edit([{ op: "focus", window: "endue.browser" }]);
    await d.settle();
    expect(d.store.get().islands.owned["endue.browser"]).toMatchObject({ kept: true });
    await d.wm.edit([{ op: "focus", window: "notes" }]);
    await d.settle();
    expect(at()).toBeUndefined();

    const moved = await desk();
    await moved.d.wm.edit([
      { op: "set-geometry", geometry: { id: "endue.browser", x: 40, y: 40, w: 500, h: 400 } },
    ]);
    await moved.d.settle();
    expect(moved.at()).toBeUndefined();

    const pinned = await desk();
    await pinned.d.wm.edit([{ op: "toggle-pin", id: "endue.browser" }]);
    await pinned.d.settle();
    expect(pinned.at()).toBeUndefined();
  });

  it("is not while it holds unsaved changes, or while the person looks at its island", async () => {
    const { d, at } = await desk();
    expect(at({ unsaved: (id) => id === "endue.browser" })).toBeUndefined();
    d.store.set((s) => ({ islands: { ...s.islands, away: { line: 1, home: { x: 0, y: 0 } } } }));
    expect(at()).toBeUndefined();
  });

  it("goes by its app's place when that place names another of the app's windows", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.browser")]));
    await d.open("endue.browser");
    await d.open("endue.browser@2");
    await d.settle();
    // Her tool's second window of the app is the island's too.
    expect(d.store.get().islands.owned["endue.browser@2"]).toMatchObject({ line: 1 });
    d.tasks(ended(1, 1_000, [row("endue.browser", "done", { window: "endue.browser" })]));
    const places = placesAt(d.store.get(), 1, "endue.browser@2");
    expect(places.map((p) => p.row.key)).toEqual(["app:endue.browser"]);
  });
});

describe("every window her work opened in an island", () => {
  it("leaves out what the person made theirs and what holds unsaved changes", async () => {
    const d = await islandDesk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.browser"), row("endue.notes"), row("endue.mail")]));
    await d.open("endue.browser");
    await d.open("endue.notes");
    await d.open("endue.mail");
    await d.settle();
    await d.wm.edit([{ op: "focus", window: "endue.mail" }]);
    await d.settle();
    await d.wm.edit([{ op: "focus", window: "notes" }]);
    await d.settle();
    const hers = hersOf(d.store.get(), 1, { unsaved: (id) => id === "endue.notes" });
    expect(hers).toEqual(["endue.browser"]);
  });
});
