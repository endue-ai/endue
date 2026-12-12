import type { UniversalData } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { chartOf, rowsOf, type UniversalEnv } from "./index";

// A chart of a few series (ADR 0637): values under two or more groups, each row with an x of its own.
const env: UniversalEnv = {
  zone: "Asia/Seoul",
  locale: "en-US",
  now: Date.parse("2026-11-04T10:00:00+09:00"),
};
const rain: UniversalData = {
  entries: [
    { id: "s1", title: "Mon", group: "Seoul", value: 3 },
    { id: "b1", title: "Mon", group: "Busan", value: 7 },
    { id: "s2", title: "Tue", group: "Seoul", value: 5 },
    { id: "b3", title: "Wed", group: "Busan", value: 9 },
  ],
};

describe("chart series", () => {
  it("values under two or more groups that share their titles draw a series per group", () => {
    const chart = chartOf(rowsOf(rain), env, "line");
    expect(chart.categories).toEqual(["Mon", "Tue", "Wed"]);
    expect(chart.series).toEqual([
      { name: "Seoul", values: [3, 5, null] },
      { name: "Busan", values: [7, null, 9] },
    ]);
    expect(chart.more).toBe(0);
    expect([chart.min, chart.max]).toEqual([0, 9]);

    // Rows that all have a start are put in time order, named by their day and time.
    const timed = chartOf(
      rowsOf(
        {
          entries: [
            { id: "a2", start: "2026-11-02T09:00:00+09:00", group: "A", value: 2 },
            { id: "b1", start: "2026-11-01T09:00:00+09:00", group: "B", value: 4 },
            { id: "a1", start: "2026-11-01T09:00:00+09:00", group: "A", value: 1 },
          ],
        },
        { zone: env.zone },
      ),
      env,
    );
    expect(timed.categories).toHaveLength(2);
    expect(timed.categories[0]).toContain("Nov 1");
    expect(timed.series).toEqual([
      { name: "A", values: [1, 2] },
      { name: "B", values: [4, null] },
    ]);
  });

  it("rows named only by their group stay one series", () => {
    const chart = chartOf(
      rowsOf({
        entries: [
          { id: "x", group: "Seoul", value: 3 },
          { id: "y", group: "Busan", value: 7 },
        ],
      }),
      env,
    );
    expect(chart.series).toEqual([]);
    expect(chart.categories).toEqual([]);
    expect(chart.points.map((p) => [p.label, p.value])).toEqual([
      ["Seoul", 3],
      ["Busan", 7],
    ]);
    // One group is one series, too: the points as today.
    const one = chartOf(
      rowsOf({ entries: rain.entries.filter((e) => (e as { group: string }).group === "Seoul") }),
      env,
    );
    expect(one.series).toEqual([]);
    expect(one.points.map((p) => p.value)).toEqual([3, 5]);
  });

  it("at most five series are drawn and the rest are counted", () => {
    const groups = ["a", "b", "c", "d", "e", "f", "g"];
    const chart = chartOf(
      rowsOf({
        entries: groups.map((group, i) => ({ id: group, title: "Mon", group, value: i + 1 })),
      }),
      env,
    );
    expect(chart.series.map((s) => s.name)).toEqual(["a", "b", "c", "d", "e"]);
    expect(chart.more).toBe(2);
    expect(chart.max).toBe(5);
  });
});
