import { describe, expect, it } from "vitest";
import { CASCADE, defineArrangeCommands, RESTORE, TILE } from "../arrange/commands";
import { islandDesk, row, task } from "../islands/fixtures";
import { goTo } from "../islands/go";
import { mountIslands } from "../islands/mount";
import { windowsOf } from "../shell/actions";
import { defineTidyCommands, FEATURE, MAKE_ROOM, TIDY } from "./commands";
import { shared } from "./layout";
import { restorable } from "./log";
import type { Tidied } from "./types";

// The desk tidies on a word (ADR 0803), on the real window manager: a 1440 × 900 app whose free
// area is 1288 × 716 at 76, 72, the person's notes window at 200, 200.
const AREA = { x: 76, y: 72, w: 1288, h: 716 };
const PLAN = { x: 100, y: 100, w: 700, h: 500 };
const MAIL = { x: 150, y: 150, w: 600, h: 400 };

async function desk() {
  const d = await islandDesk();
  defineArrangeCommands(d.ctx);
  defineTidyCommands(d.ctx);
  const run = async (id: string, args?: unknown) => {
    const out = await d.commands.run(id, args);
    await d.settle();
    return out as Tidied;
  };
  /** Where every window of the desktop in front is. */
  const places = () => Object.fromEntries(windowsOf(d.store.get()).map((w) => [w.id, d.at(w.id)]));
  const away = () => d.store.get().drawer.map((i) => i.placement?.id);
  return { ...d, run, places, away };
}

describe("desk.windows.tidy", () => {
  it("lays the windows in sight out without overlap, the window in use largest", async () => {
    const d = await desk();
    await d.open("plan", PLAN);
    await d.open("mail", MAIL);
    const before = d.places();
    const done = await d.run(TIDY);
    expect(d.at("mail")).toEqual({ x: 76, y: 72, w: 766, h: 716 });
    expect(d.at("notes")).toEqual({ x: 854, y: 72, w: 510, h: 352 });
    expect(d.at("plan")).toEqual({ x: 854, y: 436, w: 510, h: 352 });
    const rects = Object.values(d.places()) as { x: number; y: number; w: number; h: number }[];
    expect(rects.every((a, i) => rects.every((b, j) => i === j || shared(a, b) === 0))).toBe(true);
    expect(done).toMatchObject({ kind: "tidy", away: [] });
    expect(done.windows.map((w) => w.id).sort()).toEqual(["mail", "notes", "plan"]);
    // The window in use keeps the keys, and "as before" puts each window back.
    expect(d.store.get().focused).toBe("mail");
    expect(restorable(d.store.get())).toBe(true);
    await d.run(RESTORE);
    expect(d.places()).toEqual(before);
    expect(restorable(d.store.get())).toBe(false);
  });

  it("leaves windows out of sight, pinned and floating ones where they are", async () => {
    const d = await desk();
    await d.open("far", { x: 3000, y: 200, w: 500, h: 400 });
    await d.open("pinned", { x: 300, y: 300, w: 500, h: 400, pinned: true });
    await d.open("float", { x: 320, y: 320, w: 300, h: 200, floating: true });
    await d.open("plan", PLAN);
    const before = d.places();
    await d.run(TIDY);
    const after = d.places();
    for (const id of ["far", "pinned", "float"]) expect(after[id]).toEqual(before[id]);
    expect(after.plan).toEqual({ x: 76, y: 72, w: 766, h: 716 });
    expect(after.notes).toEqual({ x: 854, y: 72, w: 510, h: 716 });
  });

  it("says so when no window is in sight", async () => {
    const d = await desk();
    await d.wm.edit([{ op: "pan", to: { x: -5000, y: 0 } }]);
    await expect(d.commands.run(TIDY)).rejects.toThrow("No window here to tidy");
  });

  it("is undone as the undo stack names it, after the desk forgot the entry", async () => {
    const d = await desk();
    await d.open("plan", PLAN);
    const before = d.places();
    const done = await d.run(TIDY);
    d.store.set({ tidy: { log: [] } });
    await d.run(RESTORE, { args: {}, result: done });
    expect(d.places()).toEqual(before);
  });
});

describe("desk.windows.feature", () => {
  it("gives the window in use the view and puts the others in the drawer", async () => {
    const d = await desk();
    await d.open("plan", PLAN);
    await d.open("mail", MAIL);
    const before = d.places();
    const done = await d.run(FEATURE);
    expect(d.places()).toEqual({ mail: AREA });
    expect(d.away().sort()).toEqual(["notes", "plan"]);
    expect(done).toMatchObject({ kind: "feature", away: ["notes", "plan"] });
    expect(d.store.get().focused).toBe("mail");
    await d.run(RESTORE);
    expect(d.places()).toEqual(before);
    expect(d.away()).toEqual([]);
    expect(d.store.get().focused).toBe("mail");
  });

  it("shows the windows named side by side, the first the largest", async () => {
    const d = await desk();
    await d.open("plan", PLAN);
    await d.open("mail", MAIL);
    await d.run(FEATURE, { windows: ["plan", "notes"] });
    expect(d.places()).toEqual({
      plan: { x: 76, y: 72, w: 766, h: 716 },
      notes: { x: 854, y: 72, w: 510, h: 716 },
    });
    expect(d.away()).toEqual(["mail"]);
    // Mail had the keys and went away: the first window named has them.
    expect(d.store.get().focused).toBe("plan");
  });

  it("does not take a window that is not on this desktop", async () => {
    const d = await desk();
    await expect(d.commands.run(FEATURE, { windows: ["nowhere"] })).rejects.toThrow();
    expect(d.away()).toEqual([]);
  });
});

describe("desk.windows.make-room", () => {
  it("puts the window in use beside the one it covers", async () => {
    const d = await desk();
    await d.open("mail", { x: 232, y: 232, w: 500, h: 400 });
    const done = await d.run(MAKE_ROOM);
    expect(d.at("mail")).toEqual({ x: 612, y: 200, w: 500, h: 400 });
    expect(d.at("notes")).toEqual({ x: 200, y: 200, w: 400, h: 300 });
    expect(done).toMatchObject({
      kind: "room",
      windows: [{ id: "mail", x: 232, y: 232, w: 500, h: 400 }],
    });
    await d.run(RESTORE);
    expect(d.at("mail")).toEqual({ x: 232, y: 232, w: 500, h: 400 });
  });

  it("says so when there is no free room, or nothing is covered", async () => {
    const d = await desk();
    await d.open("plan", { ...AREA });
    await d.open("mail", MAIL);
    await expect(d.commands.run(MAKE_ROOM, { window: "mail", for: "plan" })).rejects.toThrow(
      "No room beside that window",
    );
    expect(d.at("mail")).toEqual(MAIL);
    await d.open("side", { x: 3000, y: 100, w: 300, h: 200 });
    await expect(d.commands.run(MAKE_ROOM)).rejects.toThrow("That window covers no other");
  });
});

describe("as before", () => {
  it("puts back the latest, the desk's tidying or the window manager's, one at a time", async () => {
    const d = await desk();
    await d.open("plan", PLAN);
    const first = d.places();
    await d.run(TIDY);
    const tidied = d.places();
    await d.run(TILE);
    const tiled = d.places();
    await d.run(FEATURE, { windows: ["plan"] });
    await d.run(RESTORE);
    expect(d.places()).toEqual(tiled);
    await d.run(RESTORE);
    expect(d.places()).toEqual(tidied);
    await d.run(RESTORE);
    expect(d.places()).toEqual(first);
    await expect(d.commands.run(RESTORE)).rejects.toThrow("No earlier layout to restore");
  });

  it("restores a cascade the undo stack names, and forgets its mark", async () => {
    const d = await desk();
    await d.open("plan", PLAN);
    const before = d.places();
    const done = await d.run(CASCADE);
    await d.run(RESTORE, { args: {}, result: done });
    expect(d.places()).toEqual(before);
    expect(d.store.get().tidy.log).toEqual([]);
  });
});

describe("at a work island", () => {
  async function island() {
    const d = await desk();
    mountIslands(d.ctx);
    d.tasks(task(1, [row("endue.browser"), row("endue.docs")]));
    await d.open("endue.browser");
    await d.open("endue.docs");
    await d.settle();
    await goTo(d.ctx, 1);
    await d.settle();
    return d;
  }

  it("tidy gives the windows the person moved back to the island's layout", async () => {
    const d = await island();
    const laid = { browser: d.at("endue.browser"), docs: d.at("endue.docs") };
    await d.wm.edit([
      { op: "set-geometry", geometry: { id: "endue.docs", x: 1900, y: 300, w: 420, h: 320 } },
    ]);
    await d.settle();
    expect(d.store.get().islands.owned["endue.docs"]?.moved).toBe(true);
    const done = await d.run(TIDY);
    expect(d.at("endue.docs")).toEqual(laid.docs);
    expect(d.at("endue.browser")).toEqual(laid.browser);
    expect(d.store.get().islands.owned["endue.docs"]?.moved).toBeUndefined();
    // The island had given the other window the whole place meanwhile: both moved.
    expect(done.windows.map((w) => w.id).sort()).toEqual(["endue.browser", "endue.docs"]);
    // The person's own window, out of sight at home, is not the island's to move.
    expect(d.at("notes")).toEqual({ x: 200, y: 200, w: 400, h: 300 });
  });

  it("only-these keeps the island's card in sight and makes the windows the person's", async () => {
    const d = await island();
    const place = d.store.get().islands.places[1];
    await d.run(FEATURE, { windows: ["endue.docs"] });
    const docs = d.at("endue.docs");
    expect(docs && place && docs.x).toBe((place?.x ?? 0) + 264);
    expect(d.away()).toEqual(["endue.browser"]);
    expect(d.store.get().islands.owned["endue.docs"]?.moved).toBe(true);
    await d.run(RESTORE);
    expect(d.away()).toEqual([]);
  });
});
