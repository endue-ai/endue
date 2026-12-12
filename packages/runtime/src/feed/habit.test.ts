// Repeated work at similar times is a habit (ADR 0628, #1285).
import { describe, expect, it } from "vitest";
import { findHabits, type Run } from "./habit";

const MINUTE = 60_000;
/** December 2026: the 14th is a Monday. */
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).getTime();

/** One sitting: each step a minute after the one before. */
const sitting = (day: number, hour: number, minute: number, steps: string[]): Run[] =>
  steps.map((id, i) => ({ id, at: at(day, hour, minute) + i * MINUTE }));

const MAIL = "endue.mail.open";
const CAL = "endue.calendar.open";
const TIDY = "desk.windows.tidy";
const NOTES = "endue.notes.open";

describe("habits", () => {
  it("the same steps at similar times on three weekdays are a weekday habit", () => {
    const runs = [
      ...sitting(14, 8, 55, [MAIL, CAL, TIDY]),
      ...sitting(15, 9, 5, [MAIL, CAL, TIDY]),
      ...sitting(16, 9, 10, [CAL, MAIL, TIDY]),
    ];
    const habits = findHabits(runs, at(16, 9, 30));
    expect(habits).toHaveLength(1);
    const [habit] = habits;
    expect(habit?.steps).toEqual([CAL, MAIL, TIDY]);
    expect(habit?.at).toBe("09:05");
    expect(habit?.days).toEqual(["mon", "tue", "wed", "thu", "fri"]);
    expect(habit?.seen).toBe(3);
    expect(habit?.last).toBe(at(16, 9, 12));
    // The same habit keeps its key whatever the order or the minute.
    const again = findHabits([...runs, ...sitting(17, 9, 0, [TIDY, MAIL, CAL])], at(17, 9, 30));
    expect(again[0]?.key).toBe(habit?.key);
  });

  it("two days are not a habit, nor the same steps at far-apart hours, nor one step alone", () => {
    const two = [...sitting(14, 9, 0, [MAIL, CAL]), ...sitting(15, 9, 0, [MAIL, CAL])];
    expect(findHabits(two, at(15, 10))).toEqual([]);
    const apart = [
      ...sitting(14, 9, 0, [MAIL, CAL]),
      ...sitting(15, 13, 0, [MAIL, CAL]),
      ...sitting(16, 17, 0, [MAIL, CAL]),
    ];
    expect(findHabits(apart, at(16, 18))).toEqual([]);
    const alone = [...sitting(14, 9, 0, [MAIL]), ...sitting(15, 9, 0, [MAIL])];
    alone.push(...sitting(16, 9, 0, [MAIL]));
    expect(findHabits(alone, at(16, 10))).toEqual([]);
    // Older than three weeks is forgotten.
    expect(
      findHabits([...two, ...sitting(16, 9, 0, [MAIL, CAL])], at(16, 10) + 30 * 1440 * MINUTE),
    ).toEqual([]);
  });

  it("only the steps the days share count", () => {
    const runs = [
      ...sitting(14, 9, 0, [MAIL, CAL, TIDY]),
      ...sitting(15, 9, 0, [MAIL, CAL]),
      ...sitting(16, 9, 0, [MAIL, CAL, NOTES]),
    ];
    const [habit] = findHabits(runs, at(16, 10));
    expect(habit?.steps).toEqual([MAIL, CAL]);
    // Runs more than ten minutes apart are two sittings, so they do not join.
    const split = [
      ...sitting(14, 9, 0, [MAIL]),
      ...sitting(14, 9, 20, [CAL]),
      ...sitting(15, 9, 0, [MAIL]),
      ...sitting(15, 9, 20, [CAL]),
      ...sitting(16, 9, 0, [MAIL]),
      ...sitting(16, 9, 20, [CAL]),
    ];
    expect(findHabits(split, at(16, 10))).toEqual([]);
  });

  it("the same weekday three weeks running is that day's; mixed days are every day", () => {
    const mondays = [7, 14, 21].flatMap((day) => sitting(day, 18, 0, [TIDY, NOTES]));
    expect(findHabits(mondays, at(21, 19))[0]?.days).toEqual(["mon"]);
    const mixed = [14, 16, 19].flatMap((day) => sitting(day, 8, 0, [MAIL, NOTES]));
    const [habit] = findHabits(mixed, at(19, 9));
    expect(habit?.days).toEqual([]);
    expect(habit?.at).toBe("08:00");
    const weekends = [12, 13, 19].flatMap((day) => sitting(day, 10, 0, [MAIL, NOTES]));
    expect(findHabits(weekends, at(19, 11))[0]?.days).toEqual(["sat", "sun"]);
  });
});
