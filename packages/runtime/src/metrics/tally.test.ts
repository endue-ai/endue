// The counts kept on this computer, per local day (ADR 0666, #1319).
import { describe, expect, it } from "vitest";
import { KEEP_DAYS, LAST_BUCKET, lastDays, localDay, Tally, tallyState } from "./tally";

const T0 = new Date(2026, 11, 12, 15, 0).getTime();
const DAY_MS = 86_400_000;

describe("the tally", () => {
  it("counts in the local day they happen", () => {
    const t = new Tally();
    t.count("wake.heard", localDay(T0));
    t.count("wake.heard", localDay(T0), 2);
    t.count("wake.heard", localDay(T0 - DAY_MS));
    expect(t.sum(["wake.heard"], lastDays(T0, 1))).toBe(3);
    expect(t.sum(["wake.heard"], lastDays(T0, 2))).toBe(4);
    expect(lastDays(T0, 2)).toEqual(["2026-12-12", "2026-12-11"]);
  });

  it("keeps times as 50 ms buckets and reads p50 and p90 from them", () => {
    const t = new Tally();
    const day = localDay(T0);
    for (const ms of [400, 420, 600, 800, 900, 950, 1000, 1100, 1300, 2500])
      t.time("first-sound", day, ms);
    const days = lastDays(T0, 7);
    expect(t.times("first-sound", days)).toBe(10);
    // The 5th of 10 is 900 ms: its bucket, 900-950, is read at its middle.
    expect(t.percentile("first-sound", days, 50)).toBe(925);
    // The 9th is 1300 ms.
    expect(t.percentile("first-sound", days, 90)).toBe(1325);
    expect(t.percentile("first-sound", lastDays(T0 - 30 * DAY_MS, 7), 50)).toBeUndefined();
    // A long one lands in the last bucket.
    t.time("first-sound", day, 60_000);
    expect(t.toJSON().days[day]?.ms["first-sound"]?.[String(LAST_BUCKET)]).toBe(1);
  });

  it("drops days older than 90", () => {
    const t = new Tally();
    t.count("request.done", localDay(T0 - (KEEP_DAYS - 1) * DAY_MS));
    t.count("request.done", localDay(T0 - KEEP_DAYS * DAY_MS));
    t.prune(T0);
    expect(Object.keys(t.toJSON().days)).toEqual([localDay(T0 - (KEEP_DAYS - 1) * DAY_MS)]);
  });

  it("reads back what it wrote, and an empty tally from what is not one", () => {
    const t = new Tally();
    t.count("feed.said", "2026-12-12", 3);
    t.time("first-sound", "2026-12-12", 700);
    expect(new Tally(JSON.parse(JSON.stringify(t))).toJSON()).toEqual(t.toJSON());
    expect(tallyState("nope")).toEqual({ version: 1, days: {} });
    expect(tallyState({ days: [1, 2] })).toEqual({ version: 1, days: {} });
    // Bad days, unknown names, negative counts and odd buckets are left out.
    const read = tallyState({
      days: {
        "12-12": { counts: { "wake.heard": 1 } },
        "2026-12-12": {
          counts: { "wake.heard": 2, "made.up": 4, "wake.false": -1, "feed.said": 1.5 },
          ms: { "first-sound": { "3": 1, "-1": 2, x: 1, "999": 1 }, other: { "1": 1 } },
        },
      },
    });
    expect(read.days).toEqual({
      "2026-12-12": { counts: { "wake.heard": 2 }, ms: { "first-sound": { "3": 1 } } },
    });
  });
});

it("keeps long request durations separate from first-action latency", () => {
  const t = new Tally();
  const day = localDay(T0);
  t.time("request-elapsed", day, 122000);
  t.time("first-action", day, 855);
  const reloaded = new Tally(t.toJSON());
  expect(reloaded.percentile("request-elapsed", [day], 90)).toBe(122500);
  expect(reloaded.percentile("first-action", [day], 90)).toBe(875);
});
