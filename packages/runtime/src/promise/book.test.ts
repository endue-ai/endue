// Acceptance tests of #1315 (JV-18): the book of Eris's promises, kept on this computer.
import { describe, expect, it } from "vitest";
import { Book, PledgeError } from "./book";
import { MAX_PLEDGES, MAX_TIMERS, MINUTE, type PledgeInput, TOLD_MS } from "./types";

const T0 = Date.parse("2026-12-14T05:00:00Z");
const reminder = (over: Partial<PledgeInput> = {}): PledgeInput => ({
  kind: "reminder",
  about: "빨래 꺼내라고",
  lang: "ko",
  at: T0 + 10 * MINUTE,
  ...over,
});
const timer = (minutes: number, about = ""): PledgeInput => ({
  kind: "timer",
  about,
  lang: "ko",
  at: T0 + minutes * MINUTE,
  length: minutes * MINUTE,
});

describe("the book of promises", () => {
  it("a promise survives a restart", () => {
    const book = new Book();
    const a = book.add(reminder(), T0);
    const b = book.add({ kind: "reminder", about: "", lang: "ko", on: "meeting-end" }, T0);
    const c = book.add(timer(5, "라면"), T0);
    const again = new Book(JSON.parse(JSON.stringify(book.toJSON())));
    expect(again.waiting().map((p) => p.id)).toEqual([c.id, a.id, b.id]);
    expect(again.get(a.id)).toEqual(a);
    // A new promise after the restart takes a new id.
    expect(again.add(reminder(), T0).id).not.toBe(c.id);
    // What was kept wrong is dropped, not trusted.
    expect(new Book({ pledges: [{ id: "x" }, "y"] }).waiting()).toEqual([]);
  });

  it("a due promise is told once, can be put off, and lapses after a while", () => {
    const book = new Book();
    const p = book.add(reminder(), T0);
    expect(book.due(T0 + 9 * MINUTE)).toEqual([]);
    expect(book.due(T0 + 10 * MINUTE).map((d) => d.id)).toEqual([p.id]);
    book.told(p.id, T0 + 10 * MINUTE);
    expect(book.due(T0 + 11 * MINUTE)).toEqual([]);
    // "10분 미뤄" right after: due again ten minutes from now.
    const moved = book.postpone(p.id, 10 * MINUTE, T0 + 11 * MINUTE);
    expect(moved?.at).toBe(T0 + 21 * MINUTE);
    expect(book.due(T0 + 21 * MINUTE).map((d) => d.id)).toEqual([p.id]);
    book.told(p.id, T0 + 21 * MINUTE);
    book.prune(T0 + 21 * MINUTE + TOLD_MS - 1);
    expect(book.get(p.id)).toBeDefined();
    book.prune(T0 + 21 * MINUTE + TOLD_MS);
    expect(book.get(p.id)).toBeUndefined();
    // One that waits for an event has no time to put off.
    const e = book.add({ kind: "reminder", about: "", lang: "ko", on: "back" }, T0);
    expect(book.postpone(e.id, MINUTE, T0)).toBeUndefined();
    book.fire(e.id, T0 + MINUTE);
    expect(book.due(T0 + MINUTE).map((d) => d.id)).toEqual([e.id]);
  });

  it("cancel takes the newest or the one named", () => {
    const book = new Book();
    const a = book.add(reminder({ about: "a" }), T0);
    const b = book.add(timer(5), T0 + 1000);
    expect(book.latest(T0 + 2000)?.id).toBe(b.id);
    expect(book.latest(T0 + 2000, "reminder")?.id).toBe(a.id);
    expect(book.cancel(a.id)?.id).toBe(a.id);
    expect(book.cancelled(a.id)).toBe(true);
    expect(book.cancel("nope")).toBeUndefined();
    expect(book.waiting().map((p) => p.id)).toEqual([b.id]);
  });

  it("timers list with time left, nearest first", () => {
    const book = new Book();
    book.add(timer(10, "b"), T0);
    book.add(reminder({ at: T0 + MINUTE }), T0);
    book.add(timer(3, "a"), T0);
    expect(book.timers().map((t) => t.about)).toEqual(["a", "b"]);
    // Putting off a timer lengthens it.
    const first = book.timers()[0];
    expect(book.postpone(first?.id ?? "", 2 * MINUTE, T0)?.length).toBe(5 * MINUTE);
  });

  it("one told a while before its end counts on to it, then goes", () => {
    const book = new Book();
    const p = book.add({ ...timer(35, "김치찌개"), before: 5 * MINUTE }, T0);
    expect(book.due(T0 + 30 * MINUTE - 1)).toEqual([]);
    expect(book.due(T0 + 30 * MINUTE).map((d) => d.id)).toEqual([p.id]);
    book.told(p.id, T0 + 30 * MINUTE);
    expect(book.due(T0 + 40 * MINUTE)).toEqual([]);
    book.prune(T0 + 34 * MINUTE);
    expect(new Book(book.toJSON()).timers()).toHaveLength(1);
    // "Put it off" after it was told: again then, and "cancel" takes the row too.
    const moved = book.postpone(p.id, 10 * MINUTE, T0 + 31 * MINUTE);
    expect(moved).toMatchObject({ state: "waiting", at: T0 + 41 * MINUTE });
    expect(moved?.before).toBeUndefined();
    const kept = book.add({ ...timer(60), before: 5 * MINUTE }, T0);
    expect(book.postpone(kept.id, MINUTE, T0)?.before).toBe(5 * MINUTE);
    book.told(kept.id, T0 + 56 * MINUTE);
    book.prune(T0 + 61 * MINUTE);
    expect(book.get(kept.id)).toBeUndefined();
  });

  it("keeps at most 50 promises and 10 timers, and none in the past", () => {
    const book = new Book();
    for (let i = 0; i < MAX_TIMERS; i++) book.add(timer(i + 1), T0);
    expect(() => book.add(timer(1), T0)).toThrow(PledgeError);
    for (let i = MAX_TIMERS; i < MAX_PLEDGES; i++) book.add(reminder(), T0);
    expect(() => book.add(reminder(), T0)).toThrow(/full/);
    const empty = new Book();
    expect(() => empty.add(reminder({ at: T0 - MINUTE }), T0)).toThrow(/past/);
    expect(() => empty.add({ kind: "reminder", about: "", lang: "ko" }, T0)).toThrow(/when/);
  });
});
