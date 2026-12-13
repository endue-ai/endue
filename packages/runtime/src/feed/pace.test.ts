// Eris looks after the person's pace: a long stretch without a break, and late at night (ADR 0627, #1286).
import { describe, expect, it } from "vitest";
import { Pace } from "./pace";

const MINUTE = 60_000;
const at = (hour: number, minute = 0, day = 14) => new Date(2026, 11, day, hour, minute).getTime();
const RULES = { stretch: 90, night: 23 * 60 };

/** Input once a minute from `from` for `minutes`; the last minute's time. */
const work = (pace: Pace, from: number, minutes: number) => {
  for (let i = 0; i <= minutes; i++) pace.input(from + i * MINUTE);
  return from + minutes * MINUTE;
};

describe("the person's pace", () => {
  it("a stretch without a break is told once it passes the set time", () => {
    const pace = new Pace();
    const start = at(9);
    expect(pace.due(work(pace, start, 89), RULES)).toEqual([]);
    expect(pace.due(work(pace, start + 89 * MINUTE, 1), RULES)).toEqual(["stretch"]);
    expect(pace.stretchOf(start + 90 * MINUTE)).toBe(90);
    expect(pace.due(start + 91 * MINUTE, RULES)).toEqual([]);
    expect(pace.due(work(pace, start + 90 * MINUTE, 90), RULES)).toEqual(["stretch"]);
  });

  it("five minutes without input is a break", () => {
    const pace = new Pace();
    const start = at(9);
    const end = work(pace, start, 60);
    const back = end + 6 * MINUTE;
    expect(pace.due(work(pace, back, 40), RULES)).toEqual([]);
    expect(pace.stretchOf(back + 40 * MINUTE)).toBe(40);
  });

  it("past the night hour she tells it once a night while the person is active", () => {
    const pace = new Pace();
    pace.input(at(22));
    expect(pace.due(at(22), RULES)).toEqual([]);
    pace.input(at(23, 5));
    expect(pace.due(at(23, 5), RULES)).toEqual(["night"]);
    pace.input(at(23, 30));
    expect(pace.due(at(23, 30), RULES)).toEqual([]);
    pace.input(at(1, 0, 15));
    expect(pace.due(at(1, 0, 15), RULES)).toEqual([]);
    pace.input(at(23, 10, 15));
    expect(pace.due(at(23, 10, 15), RULES)).toEqual(["night"]);
    // Not while away: nothing since 23:10, so 23:50 says nothing.
    const quiet = new Pace();
    quiet.input(at(22, 50));
    expect(quiet.due(at(23, 50), RULES)).toEqual([]);
  });

  it("it is kept and read back", () => {
    const pace = new Pace();
    const start = at(9);
    work(pace, start, 50);
    const again = new Pace(JSON.parse(JSON.stringify(pace.toJSON())));
    expect(again.due(work(again, start + 50 * MINUTE, 40), RULES)).toEqual(["stretch"]);
    const night = new Pace();
    night.input(at(23, 5));
    night.due(at(23, 5), RULES);
    const kept = new Pace(JSON.parse(JSON.stringify(night.toJSON())));
    kept.input(at(23, 40));
    expect(kept.due(at(23, 40), RULES)).toEqual([]);
    expect(new Pace("nonsense").due(at(9), RULES)).toEqual([]);
  });
});
