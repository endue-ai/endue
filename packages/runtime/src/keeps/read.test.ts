// How much each store holds and when it was last written (ADR 0667, #1320).
import { describe, expect, it } from "vitest";
import { fakeDesk, T0 } from "./fixtures";
import { readKeeps } from "./read";

describe("what each store holds", () => {
  it("reads every store's size and last write", async () => {
    const d = fakeDesk();
    d.settings.set("endue.shortcuts.chosen", [{ id: "a" }, { id: "b" }]);
    d.settings.set("endue.computer.phone-ways", [{ app: "배달한끼", for: "다시 담기", steps: [] }]);
    d.settings.set("desk.eris.protocols", [{ phrase: "작업 모드", steps: [] }]);
    d.settings.set("desk.eris.words", ["endue", "Eris", "지수"]);
    await d.ctx.bridge.storage.set("eris-feed", { items: [{ key: "a" }] });
    await d.ctx.bridge.storage.set("eris-feed-counts", { v: 1 });
    const states = await readKeeps(d.ctx, d.core);
    const of = (id: string) => states.find((s) => s.id === id);
    // Memory is read page by page; the newest edit is its last write.
    expect(of("facts")).toEqual({ id: "facts", count: 3, at: Date.parse("2026-12-11T10:00:00Z") });
    expect(of("episodes")).toEqual({ id: "episodes", count: 0 });
    expect(of("conversations")).toMatchObject({ count: 2, at: Date.parse("2026-12-12T07:00:00Z") });
    expect(of("delegations")).toMatchObject({ count: 1, at: Date.parse("2026-12-11T12:00:00Z") });
    expect(of("messenger")).toMatchObject({ count: 1, at: Date.parse("2026-12-10T09:00:00Z") });
    expect(of("friends")).toMatchObject({ count: 1, at: Date.parse("2026-12-11T09:00:00Z") });
    expect(of("phones")).toMatchObject({ count: 1, at: Date.parse("2026-12-12T08:00:00Z") });
    expect(of("timing")).toEqual({
      id: "timing",
      count: 2,
      at: Date.parse("2026-12-12T08:30:00Z"),
    });
    expect(of("wake")).toEqual({ id: "wake", count: 3 });
    expect(of("voice")).toEqual({ id: "voice", count: 4 });
    expect(of("shortcuts")).toEqual({ id: "shortcuts", count: 2 });
    expect(of("protocols")).toEqual({ id: "protocols", count: 1 });
    expect(of("ways")).toEqual({ id: "ways", count: 1 });
    expect(of("words")).toEqual({ id: "words", count: 3 });
    // What she learned: every lesson kept, the newest written last (#1383).
    expect(of("lessons")).toEqual({
      id: "lessons",
      count: 2,
      at: Date.parse("2026-12-12T06:00:00Z"),
    });
    // A shell store has no unit: its bytes, and the time the desk stamped on its last write.
    const feed = of("feed");
    expect(feed?.bytes).toBe(
      JSON.stringify({ items: [{ key: "a" }] }).length + JSON.stringify({ v: 1 }).length,
    );
    expect(feed?.at).toBe(T0);
    expect(of("habits")).toEqual({ id: "habits", bytes: 0 });
    // What was on screen (ADR 0852): its moments, the last seen latest.
    expect(of("seen")).toEqual({
      id: "seen",
      count: 5,
      at: Date.parse("2026-12-12T08:45:00.000Z"),
    });
    expect(states.map((s) => s.id)).toHaveLength(24);
  });

  it("says a store could not be read, and the others still answer", async () => {
    const d = fakeDesk();
    d.failing.add("memory.list");
    d.failing.add("memory.lessons.list");
    const states = await readKeeps(d.ctx, d.core);
    expect(states.find((s) => s.id === "facts")).toEqual({ id: "facts", failed: true });
    expect(states.find((s) => s.id === "lessons")).toEqual({ id: "lessons", failed: true });
    expect(states.find((s) => s.id === "conversations")?.count).toBe(2);
  });
});
