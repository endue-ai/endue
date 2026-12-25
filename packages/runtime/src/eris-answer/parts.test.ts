// @vitest-environment jsdom
// Her answer's parts drawn on the kit's (ADR 0888, ADR 0894, ADR 0895; how they look is held by
// `packages/ui/src/answer.test.ts`): what belongs together shares a well, numbers side by side are
// one size, a column of numbers stands at the end with its name, and the best option says so.
import { describe, expect, it } from "vitest";
import { readBlocks } from "./blocks";
import { type Hooks, renderBlocks } from "./render";

const hooks: Hooks = {
  words: {
    prev: "Previous",
    next: "Next",
    stepOf: "{n} / {m}",
    best: "Best pick",
    up: "Up",
    down: "Down",
    flat: "No change",
    table: "Table",
    value: "Value",
    less: "Less",
    more: "More",
  },
  locale: "en-US",
  did: () => {},
  say: () => {},
};
const draw = (blocks: unknown[]) => renderBlocks(readBlocks(blocks), {}, hooks);

describe("her answer's parts on the design system", () => {
  it("a tile and an option are wells; alone, a number stands on the answer itself", () => {
    const [stats, compare] = draw([
      {
        type: "stats",
        items: [
          { label: "Free", value: 4 },
          { label: "Busy", value: 2 },
        ],
      },
      {
        type: "compare",
        items: [
          { title: "A", points: ["light"] },
          { title: "B", points: ["large"] },
        ],
      },
    ]);
    for (const part of [stats, compare])
      expect([...(part?.children ?? [])].every((el) => el.classList.contains("desk-well"))).toBe(
        true,
      );
    const [stat] = draw([{ type: "stat", label: "Free", value: 4 }]);
    expect(stat?.classList.contains("desk-well")).toBe(false);
  });

  it("numbers side by side are one size, the longest saying how large", () => {
    const row = (...values: Array<string | number>) => {
      const items = values.map((value, i) => ({ label: `N${i}`, value, unit: "원" }));
      return draw([{ type: "stats", items }])[0]?.getAttribute("data-long");
    };
    // A long one steps the row down once, a longer one twice; a short row keeps its size.
    expect(row(12, 36)).toBeNull();
    expect(row(18_000_000, 36)).toBeNull();
    expect(row(18_000_000, 1_120_000, 36)).toBe("");
    expect(row(1, 2, 3, "서울특별시 강남구 역삼동")).toBe("more");
    // Where two stand in a row in a narrow place, nine characters and more take a size under.
    const digits = (value: number) => {
      const items = [1, value].map((n) => ({ label: "합", value: n, unit: "원" }));
      return draw([{ type: "stats", items }])[0]?.hasAttribute("data-digits");
    };
    expect([digits(999_999), digits(9_999_999)]).toEqual([false, true]);
  });

  it("the way a number went is an arrow said in words, by a tile's name and by a large number", () => {
    const [stat, stats] = draw([
      { type: "stat", label: "Rent", value: 5, trend: "up" },
      {
        type: "stats",
        items: [
          { label: "Rent", value: 5, trend: "down" },
          { label: "Food", value: 2, trend: "flat" },
          { label: "Fun", value: 1 },
        ],
      },
    ]);
    const trends = (part: Element | undefined, at: string) =>
      [...(part?.querySelectorAll(`${at} .desk-trend`) ?? [])].map((el) => [
        el.getAttribute("role"),
        el.getAttribute("aria-label"),
      ]);
    expect(trends(stat, ".desk-number-value")).toEqual([["img", "Up"]]);
    expect(trends(stats, ".desk-number-head")).toEqual([
      ["img", "Down"],
      ["img", "No change"],
    ]);
  });

  it("a column of numbers stands at the end of its cells, its name with it", () => {
    const [table] = draw([
      {
        type: "table",
        columns: ["Model", "Weight", "Note", "Left"],
        rows: [
          ["A", 1.24, "light", null],
          ["B", 2.1, 3, null],
          ["가장 긴 이름의 모델", null, "무거움", null],
        ],
      },
    ]);
    const heads = [...(table?.querySelectorAll("th") ?? [])];
    // Weight holds numbers (and a gap); Note mixes a number with words; Left holds nothing.
    expect(heads.map((th) => th.hasAttribute("data-number"))).toEqual([false, true, false, false]);
  });

  it("the best option says so in a badge, which is not a control", () => {
    const [compare] = draw([
      {
        type: "compare",
        items: [
          { title: "A", points: ["light"], best: true },
          { title: "B", points: ["large"] },
        ],
      },
    ]);
    const best = compare?.querySelectorAll(".desk-option-best") ?? [];
    expect(best).toHaveLength(1);
    expect(best[0]?.textContent).toBe("Best pick");
    expect(best[0]?.tagName).toBe("SPAN");
    expect(best[0]?.classList.contains("desk-chip")).toBe(false);
  });

  it("a moment on the timeline says its name beside its line, up to what comes next", () => {
    const [timeline] = draw([
      {
        type: "timeline",
        items: [
          { title: "회의", start: "10:00", end: "11:00" },
          { title: "마감", start: "12:30", kind: "mark" },
          { title: "점심", start: "13:00", end: "14:00", kind: "free" },
          { title: "퇴근", start: "15:30", kind: "mark" },
        ],
      },
    ]);
    const spans = [...(timeline?.querySelectorAll<HTMLElement>(".desk-span") ?? [])];
    expect(spans.map((span) => span.dataset.kind)).toEqual(["busy", "mark", "free", "mark"]);
    // 10:00 to 16:00: the deadline's name has the half hour to lunch, the last one the track's end.
    expect(spans.map((span) => [span.style.left, span.style.width])).toEqual([
      ["0%", "calc(16.67%)"],
      ["41.67%", "calc(8.33%)"],
      ["50%", "calc(16.67%)"],
      ["91.67%", "calc(8.33%)"],
    ]);
    expect(spans[1]?.textContent).toBe("마감");
    // Its hours run to both ends of the track, each within it.
    const hours = [...(timeline?.querySelectorAll<HTMLElement>(".desk-day-hour") ?? [])];
    expect(hours.map((hour) => hour.textContent)).toEqual([
      "10:00",
      "11:00",
      "12:00",
      "13:00",
      "14:00",
      "15:00",
      "16:00",
    ]);
    expect([hours[0]?.dataset.at, hours.at(-1)?.dataset.at]).toEqual(["start", "end"]);
    // The list a reader hears holds the spans alone, not the lines behind them.
    const list = timeline?.querySelector('[role="list"]');
    expect(list?.children).toHaveLength(4);
  });

  it("a moment on the last hour gets one more for its name, up to the day's end", () => {
    const ends = (...items: Array<Record<string, string>>) => {
      const [timeline] = draw([{ type: "timeline", items }]);
      return [...(timeline?.querySelectorAll(".desk-day-hour") ?? [])].at(-1)?.textContent;
    };
    const lunch = { title: "점심", start: "11:00", end: "12:00" };
    expect(ends(lunch)).toBe("12:00");
    expect(ends(lunch, { title: "마감", start: "12:00", kind: "mark" })).toBe("13:00");
    expect(ends(lunch, { title: "마감", start: "12:30", kind: "mark" })).toBe("13:00");
    expect(ends({ title: "야식", start: "22:00" }, { title: "자정", start: "24:00" })).toBe(
      "24:00",
    );
  });
});
