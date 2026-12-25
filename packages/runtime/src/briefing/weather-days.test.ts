// The days the weather is told for (ADR 1002), by the clock of the place.
import { describe, expect, it } from "vitest";
import { type Day, dateAt, dayStart, spansOf, zoneBySun } from "./weather-days";

const SEOUL = "Asia/Seoul";
const HOUR = 3600_000;
const at = (iso: string) => Date.parse(iso);
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
const days = (day: Day, now: string, zone: string) =>
  spansOf(day, at(now), zone).map(({ from }) => dateAt(from, zone));

describe("the days the weather is told for", () => {
  it("today is what is left of it there, and tomorrow the whole day after", () => {
    // 09:20 on Friday the 25th in Seoul.
    const now = at("2026-12-25T00:20:00Z");
    expect(spansOf("today", now, SEOUL)).toEqual([
      { ahead: 0, from: now, to: at("2026-12-25T15:00:00Z") },
    ]);
    expect(spansOf("tomorrow", now, SEOUL)).toEqual([
      { ahead: 1, from: at("2026-12-25T15:00:00Z"), to: at("2026-12-26T15:00:00Z") },
    ]);
    expect(days("after-tomorrow", "2026-12-25T00:20:00Z", SEOUL)).toEqual(["2026-12-27"]);
  });

  it("is another day in another place", () => {
    const now = "2026-12-25T00:20:00Z";
    expect(days("today", now, SEOUL)).toEqual(["2026-12-25"]);
    expect(days("today", now, "America/New_York")).toEqual(["2026-12-24"]);
    expect(days("tomorrow", now, "America/New_York")).toEqual(["2026-12-25"]);
    expect(days("saturday", now, "Pacific/Kiritimati")).toEqual(["2026-12-26"]);
  });

  it("turns with the minute at midnight, and with the year", () => {
    expect(days("today", "2026-12-31T14:59:59Z", SEOUL)).toEqual(["2026-12-31"]);
    expect(days("tomorrow", "2026-12-31T14:59:59Z", SEOUL)).toEqual(["2027-01-01"]);
    expect(days("today", "2026-12-31T15:00:00Z", SEOUL)).toEqual(["2027-01-01"]);
    expect(days("tomorrow", "2028-02-28T03:00:00Z", SEOUL)).toEqual(["2028-02-29"]);
  });

  it("a weekday is the next such day, and today counts", () => {
    const friday = "2026-12-25T00:20:00Z";
    expect(days("friday", friday, SEOUL)).toEqual(["2026-12-25"]);
    expect(days("saturday", friday, SEOUL)).toEqual(["2026-12-26"]);
    expect(days("sunday", friday, SEOUL)).toEqual(["2026-12-27"]);
    expect(days("thursday", friday, SEOUL)).toEqual(["2026-12-31"]);
    expect(spansOf("friday", at(friday), SEOUL)[0]).toMatchObject({ ahead: 0, from: at(friday) });
  });

  it("the weekend is its two days, and by then what is left of them", () => {
    expect(days("weekend", "2026-12-25T00:20:00Z", SEOUL)).toEqual(["2026-12-26", "2026-12-27"]);
    expect(days("weekend", "2026-12-28T00:20:00Z", SEOUL)).toEqual(["2027-01-02", "2027-01-03"]);
    expect(days("weekend", "2026-12-26T03:00:00Z", SEOUL)).toEqual(["2026-12-26", "2026-12-27"]);
    expect(days("weekend", "2026-12-27T03:00:00Z", SEOUL)).toEqual(["2026-12-27"]);
  });

  it("a week is seven days, each where the one before it ends", () => {
    for (const zone of [SEOUL, "Asia/Kolkata", "America/New_York", "America/Havana", "Etc/GMT"]) {
      // Clocks change in March in some of them, in Havana at midnight itself.
      const spans = spansOf("week", at("2027-03-10T13:45:00Z"), zone);
      expect(spans).toHaveLength(7);
      for (const [i, span] of spans.entries()) {
        expect(span.ahead).toBe(i);
        expect(span.to, zone).toBeGreaterThan(span.from);
        if (i > 0) expect(span.from, zone).toBe(spans[i - 1]?.to);
      }
      expect(new Set(spans.map(({ from }) => dateAt(from, zone))).size, zone).toBe(7);
    }
  });

  it("a day has the hours its clocks give it", () => {
    const hours = (now: string, zone: string) => {
      const [span] = spansOf("tomorrow", at(now), zone);
      return span ? (span.to - span.from) / HOUR : 0;
    };
    expect(hours("2027-03-13T17:00:00Z", "America/New_York")).toBe(23);
    expect(hours("2026-10-31T17:00:00Z", "America/New_York")).toBe(25);
    expect(iso(dayStart(at("2026-10-31T17:00:00Z"), 1, "America/New_York"))).toBe(
      "2026-11-01T04:00:00Z",
    );
    // No midnight that night: the clocks go from it to one.
    expect(hours("2027-03-13T17:00:00Z", "America/Havana")).toBe(23);
    expect(hours("2027-04-03T00:00:00Z", "Pacific/Auckland")).toBe(25);
    expect(hours("2026-12-25T00:20:00Z", "Asia/Kolkata")).toBe(24);
  });

  it("goes by the computer's own clock where no zone is given", () => {
    const now = new Date(2026, 11, 25, 9, 20).getTime();
    expect(spansOf("today", now)).toEqual([
      { ahead: 0, from: now, to: new Date(2026, 11, 26).getTime() },
    ]);
    expect(spansOf("tomorrow", now)[0]?.to).toBe(new Date(2026, 11, 27).getTime());
  });

  it("a place that names no zone goes by its sun", () => {
    expect(zoneBySun(126.98)).toBe("Etc/GMT-8");
    expect(zoneBySun(-74)).toBe("Etc/GMT+5");
    expect(zoneBySun(0)).toBe("Etc/GMT");
    expect(zoneBySun(-3)).toBe("Etc/GMT");
    for (const lon of [-180, -97.5, 7.49, 97.5, 180]) {
      expect(() => dayStart(0, 0, zoneBySun(lon)), String(lon)).not.toThrow();
    }
  });
});
