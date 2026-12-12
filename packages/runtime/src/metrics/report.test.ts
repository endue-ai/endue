// Each measure against its target (ADR 0665, #1319).
import { describe, expect, it } from "vitest";
import type { CountName } from "./names";
import { report } from "./report";
import { lastDays, localDay, Tally } from "./tally";

const T0 = new Date(2026, 11, 12, 15, 0).getTime();
const DAY_MS = 86_400_000;
const days = lastDays(T0, 30);

const tally = (counts: Partial<Record<CountName, number>>, daysAgo = 0) => {
  const t = new Tally();
  for (const [name, n] of Object.entries(counts))
    t.count(name as CountName, localDay(T0 - daysAgo * DAY_MS), n);
  return t;
};
const row = (t: Tally, id: string) => {
  const found = report(t, days).find((r) => r.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe("the report", () => {
  it("has every measure, and none of them met or missed with nothing counted", () => {
    const rows = report(new Tally(), days);
    expect(rows.map((r) => r.id)).toEqual([
      "missedCalls",
      "falseWakes",
      "firstSoundP50",
      "firstSoundP90",
      "requestsDone",
      "requestsUndone",
      "itemsTaken",
      "itemsDismissed",
      "timingNotes",
      "approvalsInWords",
      "checksWithGap",
    ]);
    for (const r of rows) {
      expect(r.week.verdict).toBe("none");
      expect(r.week.value).toBeUndefined();
    }
  });

  it("shares: missed calls, requests done and undone, items, approvals and checks", () => {
    const t = tally({
      "wake.heard": 19,
      "wake.missed": 1,
      "request.done": 8,
      "request.failed": 1,
      "request.stopped": 1,
      "request.undone": 1,
      "feed.said": 10,
      "feed.taken": 2,
      "feed.dismissed": 2,
      "feed.quieted": 2,
      "approval.words": 3,
      "approval.number": 1,
      "check.done": 10,
      "check.gap": 1,
    });
    expect(row(t, "missedCalls").week).toMatchObject({
      value: 0.05,
      of: 1,
      over: 20,
      verdict: "met",
    });
    expect(row(t, "requestsDone").week).toMatchObject({ value: 0.8, verdict: "missed" });
    expect(row(t, "requestsUndone").week).toMatchObject({ value: 0.125, verdict: "missed" });
    expect(row(t, "itemsTaken").week).toMatchObject({ value: 0.2, verdict: "missed" });
    expect(row(t, "itemsDismissed").week).toMatchObject({ value: 0.4, verdict: "missed" });
    expect(row(t, "approvalsInWords").week).toMatchObject({ value: 0.75, verdict: "missed" });
    expect(row(t, "checksWithGap").week).toMatchObject({ value: 0.1, verdict: "met" });
    expect(row(t, "requestsDone")).toMatchObject({ kind: "share", least: 0.85 });
  });

  it("rates: false wakes a day she listened, timing notes a week she spoke first", () => {
    const t = tally({ "wake.heard": 3, "wake.false": 1, "timing.note": 1, "feed.said": 1 });
    t.count("wake.heard", localDay(T0 - DAY_MS), 2);
    t.count("feed.said", localDay(T0 - 2 * DAY_MS));
    t.count("request.done", localDay(T0 - 3 * DAY_MS));
    // Two days she listened, one false wake: half a day.
    expect(row(t, "falseWakes").week).toMatchObject({ value: 0.5, of: 1, over: 2, verdict: "met" });
    // One note over the two days she spoke first: 3.5 a week.
    expect(row(t, "timingNotes").week).toMatchObject({ value: 3.5, over: 2, verdict: "missed" });
    // Days she never spoke first measure no timing.
    expect(row(tally({ "request.done": 3 }), "timingNotes").week.verdict).toBe("none");
  });

  it("first sound: p50 within 1 s and p90 within 1.5 s", () => {
    const t = new Tally();
    for (const ms of [600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 2000])
      t.time("first-sound", localDay(T0), ms);
    expect(row(t, "firstSoundP50").week).toMatchObject({ value: 1025, of: 10, verdict: "missed" });
    expect(row(t, "firstSoundP90").week).toMatchObject({ value: 1425, verdict: "met" });
  });

  it("the week and the month are separate windows", () => {
    const t = tally({ "request.done": 1 }, 10);
    t.count("request.failed", localDay(T0));
    expect(row(t, "requestsDone").week.value).toBe(0);
    expect(row(t, "requestsDone").month.value).toBe(0.5);
  });
});
