// @vitest-environment jsdom
// A chart in her answer (ADR 0887): read against its axis and pressed. The x position the person
// picks is kept with the answer and said to Eris; under the chart stand where its numbers are from
// and a button to the same values as a table. The x the answer is about is lit (ADR 0894).
import { describe, expect, it } from "vitest";
import { Answers, type Did } from "./answers";
import { type Block, readBlocks } from "./blocks";
import { chartTable } from "./chart-values";
import { type Hooks, renderBlocks } from "./render";
import { seenOf } from "./seen";

type Chart = Extract<Block, { type: "chart" }>;
const rain: Chart = {
  type: "chart",
  kind: "line",
  unit: "mm",
  source: "KMA, 22 Dec 09:00",
  entries: [
    { title: "Mon", group: "Seoul", value: 3 },
    { title: "Mon", group: "Busan", value: 7 },
    { title: "Tue", group: "Seoul", value: 5 },
    { title: "Tue", group: "Busan", value: 2 },
  ],
};
const steps: Chart = {
  type: "chart",
  kind: "bar",
  entries: [
    { title: "Mon", value: 4200 },
    { title: "Tue", value: 9100 },
  ],
};

const words = {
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
};

function draw(block: Chart, did: Did = {}) {
  const done: Array<[string, Did[string] | null]> = [];
  const hooks: Hooks = {
    words,
    locale: "en-US",
    did: (part, value) => done.push([part, value]),
    say: () => {},
  };
  const [figure] = renderBlocks([block], did, hooks);
  if (!figure) throw new Error("no chart was drawn");
  document.body.replaceChildren(figure);
  const view = figure.querySelector("desk-universal-view") as HTMLElement & {
    point: number | null;
  };
  const cols = () => [...(view.shadowRoot?.querySelectorAll<HTMLElement>(".chart-col") ?? [])];
  return { figure, view, cols, done };
}

describe("a chart in her answer", () => {
  it("takes where its numbers are from, and refuses a source too long to read", () => {
    const [block] = readBlocks([{ ...rain }]);
    expect(block).toEqual(rain);
    expect(() => readBlocks([{ ...rain, source: "x".repeat(121) }])).toThrow(
      /blocks\[0\]\.source is longer than 120 characters/,
    );
  });

  it("is the same values as a table: a row per x, a column per series, or one of values", () => {
    expect(chartTable(rain, "Value", "en-US")).toEqual({
      type: "table",
      columns: ["", "Seoul", "Busan"],
      rows: [
        ["Mon", 3, 7],
        ["Tue", 5, 2],
      ],
    });
    expect(chartTable({ ...steps, unit: "steps" }, "Value", "en-US")).toEqual({
      type: "table",
      columns: ["", "Value (steps)"],
      rows: [
        ["Mon", 4200],
        ["Tue", 9100],
      ],
    });
    // Rows named only by their group are one series; a series lacks a value where it has none.
    const groups: Chart = {
      type: "chart",
      kind: "bar",
      entries: [
        { group: "Seoul", value: 3 },
        { group: "Busan", value: 7 },
      ],
    };
    expect(chartTable(groups, "Value", "en-US").rows).toEqual([
      ["Seoul", 3],
      ["Busan", 7],
    ]);
    const gap: Chart = { ...rain, entries: rain.entries.slice(0, 3) };
    expect(chartTable(gap, "Value", "en-US").rows).toEqual([
      ["Mon", 3, 7],
      ["Tue", 5, null],
    ]);
  });

  it("entries that all have a time are put in time order and named by it", () => {
    const timed: Chart = {
      type: "chart",
      kind: "line",
      entries: [
        { start: "2026-12-22T09:00:00", value: 2 },
        { start: "2026-12-21T09:00:00", value: 1 },
      ],
    };
    const table = chartTable(timed, "Value", "en-US");
    expect(table.rows.map((row) => row[1])).toEqual([1, 2]);
    expect(String(table.rows[0]?.[0])).toContain("Dec 21");
  });

  it("shows its unit over its axis and its source under it, and its values as a table at a press", () => {
    const { figure, view } = draw(rain);
    // The unit stands over the chart's axis; the foot says where the numbers are from.
    expect(figure.querySelector(".desk-source")?.textContent).toBe("KMA, 22 Dec 09:00");
    expect(view.getAttribute("unit")).toBe("mm");
    expect(view.shadowRoot?.querySelector(".chart-unit")?.textContent).toBe("mm");
    // A sparkline has no axis: its foot says the unit too.
    const spark = draw({ ...rain, kind: "sparkline" });
    expect(spark.figure.querySelector(".desk-source")?.textContent).toBe("mm · KMA, 22 Dec 09:00");
    const table = figure.querySelector<HTMLElement>(".desk-answer-table");
    const asTable = figure.querySelector<HTMLButtonElement>(".desk-figure-switch");
    expect(asTable?.getAttribute("aria-label")).toBe("Table");
    expect([view.hidden, table?.hidden]).toEqual([false, true]);
    expect(asTable?.getAttribute("aria-pressed")).toBe("false");
    asTable?.click();
    expect([view.hidden, table?.hidden]).toEqual([true, false]);
    expect(asTable?.getAttribute("aria-pressed")).toBe("true");
    expect([...(table?.querySelectorAll("tbody tr") ?? [])].map((row) => row.textContent)).toEqual([
      "Mon37",
      "Tue52",
    ]);
    asTable?.click();
    expect([view.hidden, table?.hidden]).toEqual([false, true]);
  });

  it("keeps the x position the person picks with the answer, and lets go of it", () => {
    const { cols, done } = draw(rain);
    expect(cols()).toHaveLength(2);
    cols()[1]?.click();
    expect(done).toEqual([["0", { at: 1, words: "Tue: Seoul 5, Busan 2 mm" }]]);
    cols()[1]?.click();
    expect(done.at(-1)).toEqual(["0", null]);
    // Drawn again (her answer moved, or its words came anew), the pick is still on.
    const again = draw(rain, { "0": { at: 0, words: "Mon: Seoul 3, Busan 7 mm" } });
    expect(again.view.point).toBe(0);
    expect(again.cols().map((col) => col.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
  });

  it("Eris is told what a chart shows and which x position the person picked on it", () => {
    const answers = new Answers();
    const answer = answers.add({ title: "Rain", tier: "template", seconds: 30, blocks: [rain] });
    expect(seenOf(answers)?.seen[0]?.shows).toBe(
      "line chart of 4 values in mm for Seoul, Busan, Mon to Tue, highest 7 at Mon Busan, lowest 2 at Tue Busan",
    );
    answers.did(answer.id, "0", { at: 1, words: "Tue: Seoul 5, Busan 2 mm" });
    expect(seenOf(answers)?.seen[0]?.did).toEqual([
      "picked on the chart: Tue: Seoul 5, Busan 2 mm",
    ]);
    expect(answer.touched).toBe(true);
    answers.did(answer.id, "0", null);
    expect(seenOf(answers)?.seen[0]?.did).toBeUndefined();
    // One series of bars says its ends without a series' name.
    answers.add({ title: "Steps", tier: "template", seconds: 30, blocks: [steps] });
    expect(seenOf(answers)?.seen[0]?.shows).toBe(
      "bar chart of 2 values, Mon to Tue, highest 9100 at Tue, lowest 4200 at Mon",
    );
  });

  // The odd cases (docs/qa/TESTING.md): limits, repeats, a time that is not one, Korean.
  it("takes 200 entries and refuses 201; its table has a row for each, twice the same name too", () => {
    const entries = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        title: i % 2 ? "같은 이름" : `${i + 1}일`,
        value: i,
      }));
    const [most] = readBlocks([{ type: "chart", entries: entries(200) }]);
    if (most?.type !== "chart") throw new Error("not a chart");
    expect(chartTable(most, "값", "ko-KR").rows).toHaveLength(200);
    expect(() => readBlocks([{ type: "chart", entries: entries(201) }])).toThrow(
      /blocks\[0\]\.entries holds 1 to 200 items/,
    );
    expect(() => readBlocks([{ type: "chart", entries: [] }])).toThrow(/holds 1 to 200 items/);
  });

  it("a start that is no time leaves the entries in their order, named by their titles", () => {
    const loose: Chart = {
      type: "chart",
      kind: "bar",
      entries: [
        { title: "나중", start: "soon", value: 2 },
        { title: "먼저", start: "2026-12-21T09:00:00", value: 1 },
      ],
    };
    expect(chartTable(loose, "값", "ko-KR")).toEqual({
      type: "table",
      columns: ["", "값"],
      rows: [
        ["나중", 2],
        ["먼저", 1],
      ],
    });
  });

  it("says a long Korean pick to Eris within a line of 120 characters", () => {
    const answers = new Answers();
    const answer = answers.add({
      title: "걸음 수",
      tier: "template",
      seconds: 30,
      blocks: [steps],
    });
    const words = `화요일: ${"서울특별시 강남구 역삼동 ".repeat(12)}15,000 걸음`;
    answers.did(answer.id, "0", { at: 1, words });
    const [said] = seenOf(answers)?.seen[0]?.did ?? [];
    expect(said?.startsWith("picked on the chart: 화요일: 서울특별시")).toBe(true);
    expect(said?.length).toBeLessThanOrEqual(120);
    // A value kept by an earlier part at the same place is not taken for a pick.
    answers.did(answer.id, "0", 3);
    expect(seenOf(answers)?.seen[0]?.did).toBeUndefined();
  });
});
