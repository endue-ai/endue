import { afterEach, describe, expect, it, vi } from "vitest";
import { keyFor } from "../ui/marks.js";
import type { ShownModel } from "../ui/reader.js";
import { cbz } from "./build/comics";
import { disk, file, mount, recordingView } from "./harness";

afterEach(() => vi.useRealTimers());

it("keeps existing notes and rolls back a note that exceeds the file limit", async () => {
  const comic = file("~/Comics/issue.cbz");
  const key = keyFor(comic.path);
  const added = "2026-01-01T00:00:00.000Z";
  const notes = Array.from({ length: 15 }, (_, i) => ({
    unit: 0,
    offset: 0,
    text: String(i).padStart(2, "0") + "a".repeat(3998),
    added,
  }));
  const value = {
    path: comic.path,
    unit: 0,
    offset: 0,
    zoom: null,
    bookmarks: [{ unit: 0, offset: 0, label: "Page 1", added }],
    notes,
  };
  const store: Record<string, unknown> = { [key]: value };
  const view = recordingView();
  let shown: ShownModel | undefined;
  view.marks = (model) => {
    shown = model;
  };
  const { app, host, params, settle } = await mount({
    handlers: disk({ [comic.path]: cbz() }, store),
    view: () => view,
  });
  await host.command("desk.files.visit", comic);
  await settle();
  const before = JSON.stringify(store[key]);
  const writes = params("store.set").length;
  expect(new TextEncoder().encode(before).length).toBeLessThan(60 * 1024);

  await app.note({ unit: 0, offset: 0 }, `new${"x".repeat(3997)}`);
  await settle();

  expect.soft(params("store.set").length).toBe(writes);
  expect.soft(JSON.stringify(store[key]) === before).toBe(true);
  expect
    .soft(shown?.notes.map((note) => note.text.slice(0, 3)))
    .toEqual(notes.map((note) => note.text.slice(0, 3)));
  expect.soft(view.statuses.at(-1)).toEqual({
    text: "This file's notes are full; remove a note or a bookmark first.",
    tone: "warning",
  });
});

it("undo_after_removing_a_note_puts_it_back_where_it_was", async () => {
  const comic = file("~/Comics/issue.cbz");
  const key = keyFor(comic.path);
  const added = "2026-01-01T00:00:00.000Z";
  const notes = ["first", "second", "third"].map((text) => ({ unit: 0, offset: 0, text, added }));
  const value = { path: comic.path, unit: 0, offset: 0, zoom: null, bookmarks: [], notes };
  const store: Record<string, unknown> = { [key]: value };
  const view = recordingView();
  const acts: Array<{ label: string; run(): void }> = [];
  view.status = (text, act) => {
    view.statuses.push(typeof text === "function" ? text() : text);
    if (act) acts.push(act);
  };
  let shown: ShownModel | undefined;
  view.marks = (model) => {
    shown = model;
  };
  const { app, host, settle } = await mount({
    handlers: disk({ [comic.path]: cbz() }, store),
    view: () => view,
  });
  await host.command("desk.files.visit", comic);
  await settle();

  await app.forget("notes", 1);
  await settle();
  expect(view.statuses.at(-1)).toBe("Note removed.");
  expect(shown?.notes.map((n) => n.text)).toEqual(["first", "third"]);
  expect(acts.at(-1)?.label).toBe("Undo");

  acts.at(-1)?.run();
  await settle();
  expect(view.statuses.at(-1)).toBe("Note restored.");
  expect(shown?.notes.map((n) => n.text)).toEqual(["first", "second", "third"]);
  const kept = store[key] as { notes: Array<{ text: string }> };
  expect(kept.notes.map((n) => n.text)).toEqual(["first", "second", "third"]);
});

describe("the place in a book", () => {
  const A = file("~/Comics/a.cbz");
  const B = file("~/Comics/b.cbz");

  async function reading() {
    const store: Record<string, unknown> = {};
    const handlers = disk({ [A.path]: cbz(), [B.path]: cbz() }, store);
    const mounted = await mount({ handlers });
    await mounted.host.command("desk.files.visit", A);
    await mounted.settle();
    /** Turn 20 pages and zoom, the last at page 2. */
    const turn = () => {
      for (let i = 0; i < 20; i++) mounted.app.moved({ unit: i % 2, offset: 0 });
      mounted.app.zoomed(1.5);
    };
    const place = (path: string) => store[keyFor(path)];
    return { ...mounted, turn, place, saves: () => mounted.params("store.set").length };
  }

  it("is written once the person stops, not at every page turned", async () => {
    const { turn, place, saves } = await reading();
    vi.useFakeTimers();
    turn();
    await vi.advanceTimersByTimeAsync(599);
    expect(saves()).toBe(0);
    await vi.advanceTimersByTimeAsync(10);
    expect(saves()).toBe(1);
    expect(place(A.path)).toMatchObject({ unit: 1, zoom: 1.5 });
  });

  it.each([
    ["the page goes away", async ({ app }) => app.flush()],
    ["the window sleeps", async ({ host }) => host.surfaceState()],
    ["the file closes", ({ host }) => host.command("desk.buffers.closed", A)],
    ["another file opens", ({ host }) => host.command("desk.files.visit", B)],
  ] as Array<[string, (reader: Awaited<ReturnType<typeof reading>>) => Promise<unknown>]>)(
    "is written at once when %s",
    async (_when, leave) => {
      const reader = await reading();
      reader.turn();
      await leave(reader);
      await reader.settle();
      expect(reader.saves()).toBe(1);
      expect(reader.place(A.path)).toMatchObject({ unit: 1, zoom: 1.5 });
      expect(reader.place(B.path)).toBeUndefined();
    },
  );
});
