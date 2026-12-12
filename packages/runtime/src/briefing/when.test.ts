// When the morning briefing and the evening wrap-up are due (ADR 0626, #1274).
import { describe, expect, it } from "vitest";
import { dayOf } from "../eris/manner";
import { dueKind, sinceOf } from "./when";

const at = (hour: number, minute = 0, day = 14) => new Date(2026, 11, day, hour, minute).getTime();
const TIMES = { morning: 7 * 60, evening: 18 * 60 };

describe("when the briefing is due", () => {
  it("the morning briefing is due from its time until the evening's, once a day", () => {
    expect(dueKind(TIMES, {}, at(6, 59))).toBeUndefined();
    expect(dueKind(TIMES, {}, at(7))).toBe("morning");
    expect(dueKind(TIMES, {}, at(13, 30))).toBe("morning");
    // Given today: not again; the next day it is due again.
    const given = { morning: dayOf(at(7, 5)) };
    expect(dueKind(TIMES, given, at(9))).toBeUndefined();
    expect(dueKind(TIMES, given, at(7, 1, 15))).toBe("morning");
    // Switched off, never.
    expect(dueKind({ evening: TIMES.evening }, {}, at(9))).toBeUndefined();
  });

  it("the evening wrap-up is due from its time until midnight, once a day", () => {
    expect(dueKind(TIMES, {}, at(17, 59))).toBe("morning");
    expect(dueKind(TIMES, {}, at(18))).toBe("evening");
    expect(dueKind(TIMES, {}, at(23, 59))).toBe("evening");
    const given = { evening: dayOf(at(18, 2)), eveningAt: at(18, 2) };
    expect(dueKind(TIMES, given, at(22))).toBeUndefined();
    // Past midnight the wrap-up is not due; the morning one waits for its time.
    expect(dueKind(TIMES, given, at(0, 30, 15))).toBeUndefined();
    expect(dueKind({ morning: TIMES.morning }, {}, at(19))).toBeUndefined();
  });

  it("the night's runs are counted from the last wrap-up, or 18 hours back", () => {
    const now = at(7, 5, 15);
    expect(sinceOf({ eveningAt: at(18, 2) }, now)).toBe(at(18, 2));
    expect(sinceOf({}, now)).toBe(now - 18 * 3600_000);
    // A wrap-up days ago does not stretch the night.
    expect(sinceOf({ eveningAt: at(18, 2, 10) }, now)).toBe(now - 18 * 3600_000);
  });
});
