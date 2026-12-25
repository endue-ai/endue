/** Looking for a time two people have (ADR 0963): hours, days, odd calendars. */
import { describe, expect, it } from "vitest";
import {
  at,
  DAYS_MOST,
  dayOf,
  daysFrom,
  freeIn,
  type Span,
  suits,
  USUAL,
  unwired,
  wired,
  within,
  without,
} from "./windows";

const HOUR = 3_600_000;
const on = (day: number, from: number, to: number): Span => ({
  start: new Date(2026, 11, day, 0, Math.round(from * 60)).getTime(),
  end: new Date(2026, 11, day, 0, Math.round(to * 60)).getTime(),
});
const said = (spans: readonly Span[]) =>
  spans.map(({ start, end }) => {
    const text = (ms: number) => {
      const d = new Date(ms);
      return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
    };
    return `${new Date(start).getDate()} ${text(start)}-${text(end)}`;
  });
/** Thursday, 24 December 2026, ten past two. */
const NOW = new Date(2026, 11, 24, 14, 10).getTime();
const week = daysFrom(on(28, 0, 1).start, on(32, 0, 1).start);
const dinner = { hours: USUAL.dinner, minutes: USUAL.dinner.minutes };
const forDinner = { what: "dinner", minutes: 120 } as const;

/** A dentist until eight on Monday and a family dinner on Friday; a review in the afternoon. */
const MINE = [on(28, 18, 20), on(29, 15, 16.5), on(32, 17, 20), on(31, 15, 16)];
/** Pilates on Monday, late work on Tuesday, meetings by day. */
const THEIRS = [on(28, 19, 21), on(29, 18, 21), on(30, 15, 17), on(32, 16, 18)];

describe("the evenings of next week", () => {
  const free = freeIn(week, dinner, MINE, NOW);

  it("are those with two hours left", () => {
    expect(said(free)).toEqual(["29 18:30-21:00", "30 18:30-21:00", "31 18:30-21:00"]);
  });

  it("of which a friend's Eris picks what suits, at the usual hour", () => {
    const times = suits(free, forDinner, THEIRS, NOW);
    expect(said(times)).toEqual(["30 19:00-21:00", "31 19:00-21:00"]);
    expect(times.every((time) => within(time, free))).toBe(true);
  });

  it("may suit a friend on none", () => {
    const away = [{ start: on(27, 0, 1).start, end: on(33, 0, 1).start }];
    expect(suits(free, forDinner, away, NOW)).toEqual([]);
  });
});

describe("free time", () => {
  it("is cut by what overlaps it, in any order, and by nothing that only touches it", () => {
    const day = on(28, 9, 18);
    const busy = [on(28, 13, 14), on(28, 9, 10), on(28, 13.5, 15), on(28, 18, 19), on(28, 7, 9)];
    expect(said(without(day, busy, 60))).toEqual(["28 10:00-13:00", "28 15:00-18:00"]);
    expect(said(without(day, busy, 181))).toEqual([]);
    expect(said(without(day, [], 60))).toEqual(["28 9:00-18:00"]);
    // An event without a length, or one that ends before it starts, covers nothing.
    const odd = [on(28, 12, 12), { start: day.end, end: day.start }];
    expect(said(without(day, odd, 60))).toEqual(["28 9:00-18:00"]);
  });

  it("today begins half an hour from now", () => {
    const today = daysFrom(NOW, NOW);
    const late = new Date(2026, 11, 24, 18, 50).getTime();
    expect(said(freeIn(today, { hours: USUAL.dinner, minutes: 60 }, [], late))).toEqual([
      "24 19:20-21:00",
    ]);
    const tooLate = new Date(2026, 11, 24, 20, 45).getTime();
    expect(freeIn(today, dinner, [], tooLate)).toEqual([]);
  });

  it("covers two weeks at most and thirty-one stretches", () => {
    expect(daysFrom(on(1, 0, 1).start, on(31, 0, 1).start)).toHaveLength(DAYS_MOST);
    expect(daysFrom(on(5, 0, 1).start, on(4, 0, 1).start)).toEqual([]);
    const busy = daysFrom(on(25, 0, 1).start, on(38, 0, 1).start).flatMap((day) =>
      [10, 12, 14, 16].map((h) => ({ start: at(day, h * 60), end: at(day, h * 60 + 30) })),
    );
    const days = daysFrom(on(25, 0, 1).start, on(38, 0, 1).start);
    expect(freeIn(days, { hours: USUAL.meeting, minutes: 30 }, busy, NOW)).toHaveLength(31);
  });
});

describe("the hour of a time", () => {
  const pick = (free: Span[], what: "dinner" | "lunch" = "dinner", minutes = 120) =>
    said(suits(free, { what, minutes }, [], NOW));

  it("is the nearest half hour when the usual one is taken", () => {
    expect(pick([on(30, 19.25, 22)])).toEqual(["30 19:30-21:30"]);
    expect(pick([on(30, 16, 20.25)])).toEqual(["30 18:00-20:00"]);
    // Exactly as long as it takes: it starts where the free time does.
    expect(pick([on(30, 19.25, 21.25)])).toEqual(["30 19:15-21:15"]);
  });

  it("puts a day at the usual hour before a day far from it, and offers a day once", () => {
    const offered = [on(29, 21, 23.5), on(30, 18, 22), on(30, 22, 24), on(31, 18.5, 21.5)];
    expect(pick(offered)).toEqual(["30 19:00-21:00", "31 19:00-21:00", "29 21:00-23:00"]);
  });

  it("is over once it is past", () => {
    expect(pick([on(23, 18, 22)])).toEqual([]);
  });
});

describe("a day", () => {
  it("is one the calendar has", () => {
    expect(dayOf("2026-12-30")).toBe(on(30, 0, 1).start);
    expect(dayOf(" 2027-01-01 ")).toBe(new Date(2027, 0, 1).getTime());
    for (const odd of ["2026-02-30", "2026-13-01", "12/30", "", "2026-12-30T19:00"])
      expect(dayOf(odd)).toBeUndefined();
  });

  it("goes over the wire as moments and comes back the same", () => {
    const time = on(30, 19, 21);
    const sent = wired(time);
    expect(sent.start).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/u);
    expect(unwired(sent)).toEqual(time);
    expect(time.end - time.start).toBe(2 * HOUR);
  });

  it("does not take a time that was not offered", () => {
    const free = [on(30, 18.5, 21)];
    expect(within(on(30, 19, 21), free)).toBe(true);
    expect(within(on(30, 19, 21.5), free)).toBe(false);
    expect(within(on(31, 19, 21), free)).toBe(false);
    expect(within({ start: free[0]?.start ?? 0, end: free[0]?.start ?? 0 }, free)).toBe(false);
  });
});
