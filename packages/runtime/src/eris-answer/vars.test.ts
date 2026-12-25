// Sliders, steppers and formulas in her answer (ADR 0889): how they are read and refused, what the
// numbers are where the controls stand, a chart drawn over a range, and what Eris is told.
import { describe, expect, it } from "vitest";
import { keptView, readCard } from "../eris-card/model";
import { Answers } from "./answers";
import { autoBlocks } from "./auto";
import { type Block, readBlocks } from "./blocks";
import { chartTable } from "./chart-values";
import { DASH, envOf, resolved, solidChart, varsOf } from "./resolve";
import { seenOf } from "./seen";
import { fromTemplate } from "./templates";
import { snap } from "./vars-read";

const savings = () =>
  readBlocks([
    { type: "lead", text: "매달 모으면 이만큼 됩니다." },
    {
      type: "slider",
      name: "monthly",
      label: "매달 넣는 돈",
      value: 500000,
      min: 100000,
      max: 2000000,
      step: 100000,
      unit: "원",
    },
    { type: "stepper", name: "years", label: "기간", value: 3, min: 1, max: 10, unit: "년" },
    { type: "stat", label: "모은 돈", value: "=monthly * years * 12", unit: "원" },
    {
      type: "rows",
      items: [
        { label: "한 해에", value: "=monthly * 12" },
        { label: "금리", value: "연 3.5%" },
      ],
    },
    { type: "progress", label: "목표까지", value: "=monthly * years * 12", max: 100000000 },
    {
      type: "chart",
      kind: "line",
      unit: "원",
      each: { name: "y", from: 1, to: "=years", unit: "년" },
      lines: [{ value: "=monthly * 12 * y" }],
    },
  ]);

describe("sliders, steppers and formulas", () => {
  it("reads a slider and a stepper, with the stepper's usual ends and steps", () => {
    const [slider, stepper, loose] = readBlocks([
      {
        type: "slider",
        name: "rate",
        label: "Rate",
        value: 3.5,
        min: 0,
        max: 10,
        step: 0.1,
        unit: "%",
      },
      { type: "stepper", name: "guests", label: "Guests", value: 4 },
      { type: "slider", name: "share", label: "Share", value: 0.5, min: 0, max: 1 },
    ]);
    expect(slider).toEqual({
      type: "slider",
      name: "rate",
      label: "Rate",
      value: 3.5,
      min: 0,
      max: 10,
      step: 0.1,
      unit: "%",
    });
    expect(stepper).toEqual({
      type: "stepper",
      name: "guests",
      label: "Guests",
      value: 4,
      min: 0,
      max: 9999,
      step: 1,
    });
    // Ends that are not whole numbers apart are a hundred steps.
    expect(loose).toMatchObject({ step: 0.01 });
  });

  it("puts a value on its steps and within its ends, without a float's noise", () => {
    const [low, high, between] = readBlocks([
      { type: "slider", name: "a", label: "A", value: -5, min: 0, max: 10 },
      { type: "slider", name: "b", label: "B", value: 99, min: 0, max: 10 },
      { type: "slider", name: "c", label: "C", value: 0.34, min: 0, max: 1, step: 0.1 },
    ]);
    expect([low, high, between].map((block) => (block as { value: number }).value)).toEqual([
      0, 10, 0.3,
    ]);
    expect(snap(0.1 + 0.2, { min: 0, max: 1, step: 0.1 })).toBe(0.3);
    expect(snap(7, { min: 1, max: 10, step: 4 })).toBe(9);
    expect(snap(10, { min: 1, max: 10, step: 4 })).toBe(9);
  });

  it("refuses a control it cannot use, saying what to change", () => {
    const slider = { type: "slider", name: "n", label: "N", value: 1, min: 0, max: 10 };
    expect(() => readBlocks([{ ...slider, name: "2n" }])).toThrow(
      /blocks\[0\]\.name is a word of letters, digits and _ that formulas read: months/,
    );
    expect(() => readBlocks([{ ...slider, name: "max" }])).toThrow(/blocks\[0\]\.name is a word/);
    expect(() => readBlocks([{ ...slider, name: "개월" }])).toThrow(/blocks\[0\]\.name is a word/);
    expect(() => readBlocks([{ ...slider, label: "" }])).toThrow(/blocks\[0\]\.label is needed/);
    expect(() => readBlocks([{ ...slider, min: 10 }])).toThrow(
      /blocks\[0\]\.max must be above its min/,
    );
    expect(() => readBlocks([{ ...slider, step: 0 }])).toThrow(/blocks\[0\]\.step must be above 0/);
    expect(() => readBlocks([{ ...slider, max: 1e9, step: 1 }])).toThrow(/more than 10000 steps/);
    expect(() => readBlocks([{ ...slider, min: undefined }])).toThrow(
      /blocks\[0\]\.min must be a number/,
    );
    expect(() => readBlocks([slider, { ...slider, label: "Again" }])).toThrow(
      /blocks\[1\]\.name is n, the name of blocks\[0\] too/,
    );
  });

  it("takes six controls in an answer and refuses a seventh, in tabs too", () => {
    const control = (n: number) => ({ type: "stepper", name: `v${n}`, label: `V${n}`, value: 1 });
    expect(readBlocks([1, 2, 3, 4, 5, 6].map(control))).toHaveLength(6);
    expect(() => readBlocks([1, 2, 3, 4, 5, 6, 7].map(control))).toThrow(
      /blocks holds at most 6 sliders and steppers/,
    );
    const tabs = {
      type: "tabs",
      items: [
        { title: "A", blocks: [control(1)] },
        { title: "B", blocks: [control(1)] },
      ],
    };
    expect(() => readBlocks([tabs])).toThrow(
      /blocks\[0\]\.items\[1\]\.blocks\[0\]\.name is v1, the name of blocks\[0\]\.items\[0\]\.blocks\[0\] too/,
    );
  });

  it("refuses a formula that does not read, or reads a name no control has", () => {
    const stepper = { type: "stepper", name: "guests", label: "Guests", value: 4 };
    expect(() =>
      readBlocks([stepper, { type: "stat", label: "Eggs", value: "=guests *" }]),
    ).toThrow(
      /blocks\[1\]\.value ends where a number or a name is expected\. A formula is "=monthly \* months"/,
    );
    expect(() =>
      readBlocks([stepper, { type: "stat", label: "Eggs", value: "=guest * 2" }]),
    ).toThrow(/blocks\[1\]\.value reads guest; the names here are guests/);
    expect(() => readBlocks([{ type: "rows", items: [{ label: "x", value: "=a + 1" }] }])).toThrow(
      /blocks\[0\]\.items\[0\]\.value reads a; the answer has no slider or stepper to name it/,
    );
    expect(() =>
      readBlocks([stepper, { type: "table", columns: ["a"], rows: [["=guests * b"]] }]),
    ).toThrow(/blocks\[1\]\.rows\[0\]\[0\] reads b/);
    expect(() =>
      readBlocks([stepper, { type: "chart", entries: [{ title: "x", value: "=nope" }] }]),
    ).toThrow(/blocks\[1\]\.entries\[0\]\.value reads nope/);
    // A formula of numbers alone needs no control; text that only looks like one is text.
    expect(readBlocks([{ type: "stat", label: "Dozen", value: "=3 * 4" }])).toHaveLength(1);
    expect(readBlocks([{ type: "rows", items: [{ label: "x", value: "a = b" }] }])).toHaveLength(1);
  });

  it("a chart draws lines over a range, or entries, not both; its range's name is its own", () => {
    const stepper = { type: "stepper", name: "years", label: "Years", value: 3 };
    const chart = {
      type: "chart",
      each: { name: "y", from: 1, to: "=years" },
      lines: [{ value: "=y * 2" }],
    };
    expect(readBlocks([stepper, chart])[1]).toMatchObject({
      kind: "bar",
      entries: [],
      each: { name: "y", from: 1, to: "=years" },
      lines: [{ value: "=y * 2" }],
    });
    expect(() => readBlocks([stepper, { ...chart, entries: [{ value: 1 }] }])).toThrow(
      /blocks\[1\] takes entries, or each with lines/,
    );
    expect(() => readBlocks([stepper, { ...chart, lines: [] }])).toThrow(
      /lines holds 1 to 5 items/,
    );
    expect(() => readBlocks([stepper, { ...chart, lines: [{ value: 3 }] }])).toThrow(
      /blocks\[1\]\.lines\[0\]\.value is a formula over y: "=rate \* y"/,
    );
    expect(() =>
      readBlocks([stepper, { ...chart, each: { name: "years", from: 1, to: 5 } }]),
    ).toThrow(/blocks\[1\]\.lines\[0\]\.value is over years, the name of blocks\[0\] too/);
    // The range's ends read the controls, not the range's own name.
    expect(() =>
      readBlocks([stepper, { ...chart, each: { name: "y", from: 1, to: "=y" } }]),
    ).toThrow(/blocks\[1\]\.each\.to reads y/);
  });

  it("works every formula out where the controls stand: the person's values over the answer's own", () => {
    const blocks = savings();
    expect(envOf(blocks, {})).toEqual({ monthly: 500000, years: 3 });
    // The slider is part 1, the stepper part 2; a value off its steps is put on them.
    const env = envOf(blocks, { "1": 1_040_000, "2": 5 });
    expect(env).toEqual({ monthly: 1_000_000, years: 5 });
    const [, , , stat, rows, progress] = resolved(blocks, env);
    expect(stat).toMatchObject({ type: "stat", value: 60_000_000 });
    expect(rows).toMatchObject({
      items: [
        { label: "한 해에", value: 12_000_000 },
        { label: "금리", value: "연 3.5%" },
      ],
    });
    expect(progress).toMatchObject({ value: 60_000_000, max: 100_000_000 });
    // What the person kept at a part that is no control's is not taken for its value.
    expect(envOf(blocks, { "1": "many", "3": 9 })).toEqual({ monthly: 500000, years: 3 });
  });

  it("a formula with no number shows a dash, and a chart leaves that entry out", () => {
    const blocks = readBlocks([
      { type: "stepper", name: "n", label: "N", value: 0 },
      { type: "stat", label: "Each", value: "=12 / n" },
      { type: "table", columns: ["a", "b"], rows: [["=12 / n", "=n + 1"]] },
      { type: "progress", label: "Done", value: "=1 / n", max: "=n" },
      {
        type: "chart",
        entries: [
          { title: "a", value: "=1 / n" },
          { title: "b", value: "=n + 2" },
        ],
      },
    ]);
    const [, stat, table, progress, chart] = resolved(blocks, envOf(blocks, {}));
    expect(stat).toMatchObject({ value: DASH });
    expect(table).toMatchObject({ rows: [[DASH, 1]] });
    expect(progress).toMatchObject({ value: 0, max: 1 });
    expect(chart).toMatchObject({ entries: [{ title: "b", value: 2 }] });
  });

  it("draws a chart's lines over its range, in wider steps when the range is long", () => {
    const [, , , , , , chart] = savings();
    if (chart?.type !== "chart") throw new Error("not a chart");
    expect(solidChart(chart, { monthly: 500000, years: 3 }).entries).toEqual([
      { title: "1년", value: 6_000_000 },
      { title: "2년", value: 12_000_000 },
      { title: "3년", value: 18_000_000 },
    ]);
    expect(chartTable(chart, "값", "ko-KR", { monthly: 100000, years: 2 }).rows).toEqual([
      ["1년", 1_200_000],
      ["2년", 2_400_000],
    ]);
    const [long] = readBlocks([
      {
        type: "chart",
        each: { name: "m", from: 0, to: 1000 },
        lines: [
          { group: "A", value: "=m" },
          { group: "B", value: "=m * 2" },
        ],
      },
    ]);
    if (long?.type !== "chart") throw new Error("not a chart");
    const entries = solidChart(long, {}).entries;
    // Two lines share a chart's 200 entries: a hundred points each, from the first to the last.
    expect(entries).toHaveLength(200);
    expect(entries.at(0)).toEqual({ title: "0", group: "A", value: 0 });
    expect(entries.at(-1)).toEqual({ title: "1000", group: "B", value: 2000 });
    // A range that runs backwards, or by no step, draws nothing.
    const back = { ...long, each: { name: "m", from: 5, to: 1 } };
    expect(solidChart(back, {}).entries).toEqual([]);
    expect(
      solidChart({ ...long, each: { name: "m", from: 0, to: 5, step: 0 } }, {}).entries,
    ).toEqual([]);
  });

  it("tells Eris where the controls stand and the numbers that follow, and what the person set", () => {
    const answers = new Answers();
    const answer = answers.add({ title: "적금", tier: "blocks", seconds: 60, blocks: savings() });
    const shows = () => seenOf(answers)?.seen[0]?.shows ?? "";
    expect(shows()).toContain("slider 매달 넣는 돈: 500000 원 (100000 to 2000000)");
    expect(shows()).toContain("stepper 기간: 3 년 (1 to 10)");
    expect(shows()).toContain("모은 돈: 18000000 원");
    answers.did(answer.id, "1", 1_000_000);
    answers.did(answer.id, "2", 5);
    expect(shows()).toContain("slider 매달 넣는 돈: 1000000 원");
    expect(shows()).toContain("모은 돈: 60000000 원");
    expect(seenOf(answers)?.seen[0]?.did).toEqual([
      "set 매달 넣는 돈 to 1000000 원",
      "set 기간 to 5 년",
    ]);
  });

  it("a kept card holds numbers, not formulas, where the controls start", () => {
    const card = readCard({ title: "Savings", blocks: savings() });
    const view = keptView(card, {
      id: "eris.savings",
      title: "Savings",
      createdAt: "2026-12-22T00:00:00Z",
    });
    const text = JSON.stringify(view);
    expect(text).not.toContain("=monthly");
    expect(text).toContain("18000000");
    expect(text).toContain('"title":"3년","value":18000000');
    // Read again, a read card is the same card.
    expect(readCard({ title: "Savings", blocks: card.blocks }).blocks).toEqual(card.blocks);
  });

  it("the calc template makes inputs, then one number large or a row of them, then a chart", () => {
    const blocks = fromTemplate("calc", {
      headline: "Eggs for brunch",
      inputs: [{ name: "guests", label: "Guests", value: 4, min: 1, max: 12, type: "stepper" }],
      results: [{ label: "Eggs", value: "=guests * 2", unit: "eggs" }],
    });
    expect(blocks.map((block) => block.type)).toEqual(["lead", "stepper", "stat"]);
    const two = fromTemplate("calc", {
      inputs: [{ name: "km", label: "Distance", value: 10, min: 1, max: 100, unit: "km" }],
      results: [
        { label: "Time", value: "=round(km / 5 * 60)", unit: "min" },
        { label: "Fuel", value: "=round(km * 0.07, 1)", unit: "L" },
      ],
      chart: {
        kind: "line",
        each: { name: "d", from: 0, to: "=km", step: 5 },
        lines: [{ value: "=d * 0.07" }],
      },
    });
    expect(two.map((block) => block.type)).toEqual(["slider", "stats", "chart"]);
    expect(() => fromTemplate("calc", { inputs: [], results: [] })).toThrow(
      /data\.inputs holds 1 to 4 items/,
    );
    expect(() =>
      fromTemplate("calc", {
        inputs: [{ name: "a", label: "A", value: 1, min: 0, max: 5 }],
        results: [{ label: "B", value: "=b" }],
      }),
    ).toThrow(/reads b; the names here are a.*the calc template's data is/);
  });

  it("a card's template and its composed parts are one answer: their names hold together", () => {
    const stepper = { type: "stepper", name: "guests", label: "Guests", value: 4 };
    expect(() =>
      readCard({
        template: "calc",
        data: {
          inputs: [{ name: "guests", label: "Guests", value: 4, min: 1, max: 12 }],
          results: [{ label: "Eggs", value: "=guests * 2" }],
        },
        blocks: [stepper],
      }),
    ).toThrow(/card\[2\]\.name is guests, the name of card\[0\] too/);
  });

  it("the names of one drawing are set and heard, and a value that did not change is not said", () => {
    const blocks = savings();
    const vars = varsOf(blocks, { "2": 4 });
    expect(vars.env()).toEqual({ monthly: 500000, years: 4 });
    let heard = 0;
    const off = vars.on(() => {
      heard += 1;
    });
    vars.set("years", 4);
    expect(heard).toBe(0);
    vars.set("years", 6);
    expect([heard, vars.env().years]).toEqual([1, 6]);
    off();
    vars.set("years", 7);
    expect(heard).toBe(1);
  });

  it("words that only start with = stay words: a spreadsheet's formula, a name no control has", () => {
    const composed: Block[] = [
      {
        type: "rows",
        items: [
          { label: "합계 수식", value: "=SUM(B1:B5)" },
          { label: "셀", value: "=A1 + B1" },
          { label: "셈", value: "=3 + 4" },
        ],
      },
      { type: "table", columns: ["셀", "수식"], rows: [["C1", "=A1*B1"]] },
    ];
    // Read as a card, a formula must read and name a control.
    expect(() => readBlocks(composed)).toThrow(/blocks\[0\]\.items\[0\]\.value /);
    // Drawn all the same, text that is no formula of this answer stays as written.
    const [rows, table] = resolved(composed, {});
    expect(rows).toMatchObject({
      items: [{ value: "=SUM(B1:B5)" }, { value: "=A1 + B1" }, { value: 7 }],
    });
    expect(table).toMatchObject({ rows: [["C1", "=A1*B1"]] });
    // Laid out from her own words, rows and a table are what she said, a sum too.
    const said = autoBlocks(
      "이렇게 씁니다.\n\n셈: =3 + 4\n합계: =SUM(B1:B5)\n\n| 셀 | 수식 |\n| --- | --- |\n| C1 | =1+1 |",
    );
    expect(resolved(said, {})).toEqual(said);
    const answers = new Answers();
    answers.add({ title: "수식", tier: "words", seconds: 20, blocks: said });
    expect(seenOf(answers)?.seen[0]?.shows).toContain("셈: =3 + 4");
    const card = new Answers();
    card.add({ title: "수식", tier: "blocks", seconds: 60, blocks: [composed[0] as Block] });
    expect(seenOf(card)?.seen[0]?.shows).toContain("셈: 7");
  });
});
