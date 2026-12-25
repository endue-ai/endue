// @vitest-environment jsdom
// A slider and a stepper in her answer (ADR 0889): moving one works the answer's formulas out
// again at once, in the numbers, the rows, the progress bar, the table and the chart; where it
// stands is kept with the answer, and the parts that read no formula stay as the person left them.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Did } from "./answers";
import { autoBlocks } from "./auto";
import { readBlocks } from "./blocks";
import { type Hooks, renderBlocks } from "./render";

const words = {
  prev: "이전",
  next: "다음",
  stepOf: "{n} / {m}",
  best: "추천",
  up: "오름",
  down: "내림",
  flat: "변동 없음",
  table: "표",
  value: "값",
  less: "줄이기",
  more: "늘리기",
};

function draw(blocks: unknown[], did: Did = {}) {
  const done: Array<[string, Did[string] | null]> = [];
  const hooks: Hooks = {
    words,
    locale: "ko-KR",
    // As her answers keep it: in the same record the parts are drawn from.
    did: (part, value) => {
      done.push([part, value]);
      if (value === null) delete did[part];
      else did[part] = value;
    },
    say: () => {},
  };
  const root = document.createElement("div");
  root.append(...renderBlocks(readBlocks(blocks), did, hooks));
  document.body.replaceChildren(root);
  const part = (type: string, nth = 0) =>
    root.querySelectorAll<HTMLElement>(`[data-part="${type}"]`)[nth] as HTMLElement;
  const slide = (to: number, nth = 0) => {
    const range = root.querySelectorAll<HTMLInputElement>(".desk-range")[nth] as HTMLInputElement;
    range.value = String(to);
    range.dispatchEvent(new Event("input", { bubbles: true }));
    return range;
  };
  return { root, part, slide, done };
}

const savings = [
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
  { type: "stepper", name: "years", label: "기간", value: 3, min: 1, max: 5, unit: "년" },
  { type: "stat", label: "모은 돈", value: "=monthly * years * 12", unit: "원" },
  { type: "rows", items: [{ label: "한 해에", value: "=monthly * 12" }] },
  { type: "progress", label: "목표까지", value: "=monthly * years * 12", max: 100000000 },
  { type: "table", columns: ["해", "모은 돈"], rows: [["첫 해", "=monthly * 12"]] },
  {
    type: "chart",
    kind: "line",
    unit: "원",
    each: { name: "y", from: 1, to: "=years", unit: "년" },
    lines: [{ value: "=monthly * 12 * y" }],
  },
  { type: "checklist", items: [{ text: "통장 만들기" }, { text: "자동이체 걸기" }] },
];

afterEach(() => vi.useRealTimers());

describe("a slider and a stepper in her answer", () => {
  it("a slider is named by its label, says where it stands with its unit, and shows its two ends", () => {
    const { part } = draw(savings);
    const slider = part("slider");
    const range = slider.querySelector("input") as HTMLInputElement;
    expect(range.type).toBe("range");
    expect([range.min, range.max, range.step, range.value]).toEqual([
      "100000",
      "2000000",
      "100000",
      "500000",
    ]);
    expect(slider.querySelector(`label[for="${range.id}"]`)?.textContent).toBe("매달 넣는 돈");
    expect(slider.querySelector(".desk-control-value")?.textContent).toBe("500,000원");
    expect(range.getAttribute("aria-valuetext")).toBe("500,000 원");
    expect(
      [...slider.querySelectorAll(".desk-control-ends span")].map((end) => end.textContent),
    ).toEqual(["100,000", "2,000,000"]);
  });

  it("moving the slider works the numbers out again at once: stat, rows, progress, table, chart", () => {
    const { part, slide } = draw(savings);
    expect(part("stat").querySelector(".desk-number-value")?.textContent).toBe("18,000,000원");
    slide(1_000_000);
    expect(part("slider").querySelector(".desk-control-value")?.textContent).toBe("1,000,000원");
    expect(part("stat").querySelector(".desk-number-value")?.textContent).toBe("36,000,000원");
    expect(part("rows").querySelector("dd")?.textContent).toBe("12,000,000");
    const bar = part("progress").querySelector('[role="progressbar"]');
    expect(bar?.getAttribute("aria-valuenow")).toBe("36000000");
    expect(part("progress").querySelector<HTMLElement>(".desk-meter-fill")?.style.width).toBe(
      "36%",
    );
    expect(part("table").querySelector("tbody td:last-child")?.textContent).toBe("12,000,000");
    const view = part("chart").querySelector("desk-universal-view") as unknown as {
      data: { entries: Array<{ title: string; value: number }> };
    };
    expect(view.data.entries.map((entry) => [entry.title, entry.value])).toEqual([
      ["1년", 12_000_000],
      ["2년", 24_000_000],
      ["3년", 36_000_000],
    ]);
    // The chart's own table follows too, whichever of the two is shown.
    expect(
      [...part("chart").querySelectorAll(".desk-table tbody tr")].map((row) => row.textContent),
    ).toEqual(["1년12,000,000", "2년24,000,000", "3년36,000,000"]);
  });

  it("keeps where the slider stands with the answer once it rests, and at once when let go", () => {
    vi.useFakeTimers();
    const { slide, done } = draw(savings);
    slide(700_000);
    slide(800_000);
    expect(done).toEqual([]);
    vi.advanceTimersByTime(250);
    expect(done).toEqual([["0", 800_000]]);
    const range = slide(1_240_000);
    range.dispatchEvent(new Event("change", { bubbles: true }));
    // Let go between two steps, it stands on the nearer one; the rest does not say it twice.
    expect(done.at(-1)).toEqual(["0", 1_200_000]);
    vi.advanceTimersByTime(250);
    expect(done).toHaveLength(2);
  });

  it("a stepper counts by its buttons within its ends, each named for a reader, and is kept at once", () => {
    const { part, done } = draw(savings);
    const stepper = part("stepper");
    const [less, more] = stepper.querySelectorAll<HTMLButtonElement>("button");
    expect([less?.getAttribute("aria-label"), more?.getAttribute("aria-label")]).toEqual([
      "기간: 줄이기",
      "기간: 늘리기",
    ]);
    const group = stepper.querySelector('[role="group"]');
    expect(document.getElementById(group?.getAttribute("aria-labelledby") ?? "")?.textContent).toBe(
      "기간",
    );
    more?.click();
    more?.click();
    expect(stepper.querySelector(".desk-control-value")?.textContent).toBe("5년");
    expect(more?.disabled).toBe(true);
    more?.click();
    expect(done).toEqual([
      ["1", 4],
      ["1", 5],
    ]);
    expect(part("stat").querySelector(".desk-number-value")?.textContent).toBe("30,000,000원");
    for (let n = 0; n < 6; n += 1) less?.click();
    expect(stepper.querySelector(".desk-control-value")?.textContent).toBe("1년");
    expect([less?.disabled, more?.disabled]).toEqual([true, false]);
    expect(stepper.querySelector(".desk-control-value")?.getAttribute("aria-live")).toBe("polite");
  });

  it("drawn again, the controls stand where the person left them and the numbers follow", () => {
    const { part } = draw(savings, { "0": 2_000_000, "1": 2 });
    expect((part("slider").querySelector("input") as HTMLInputElement).value).toBe("2000000");
    expect(part("stepper").querySelector(".desk-control-value")?.textContent).toBe("2년");
    expect(part("stat").querySelector(".desk-number-value")?.textContent).toBe("48,000,000원");
    // What was kept there by another part (a tab's number, a picked choice) is not a value.
    const other = draw(savings, { "0": "a lot", "1": [true] as unknown as Did[string] });
    expect(other.part("stat").querySelector(".desk-number-value")?.textContent).toBe(
      "18,000,000원",
    );
  });

  it("a part that reads no formula keeps its element, and what the person did in it", () => {
    const { part, slide, root } = draw(savings);
    const checklist = part("checklist");
    const box = checklist.querySelector("input") as HTMLInputElement;
    box.click();
    const slider = part("slider");
    slide(900_000);
    expect(root.querySelector('[data-part="checklist"]')).toBe(checklist);
    expect((checklist.querySelector("input") as HTMLInputElement).checked).toBe(true);
    expect(root.querySelector('[data-part="slider"]')).toBe(slider);
    expect(document.activeElement === null || root.contains(slider)).toBe(true);
  });

  it("a formula with no number shows a dash, and comes back when the control moves on", () => {
    const { part } = draw([
      { type: "stepper", name: "n", label: "나눌 사람", value: 0, min: 0, max: 4, unit: "명" },
      { type: "stat", label: "한 사람 몫", value: "=round(12 / n, 1)", unit: "조각" },
    ]);
    expect(part("stat").querySelector(".desk-number-value")?.textContent).toBe("—조각");
    part("stepper").querySelectorAll<HTMLButtonElement>("button")[1]?.click();
    expect(part("stat").querySelector(".desk-number-value")?.textContent).toBe("12조각");
  });

  it("reaches the parts inside a tab, the one shown now and the one shown next", () => {
    const { root, part } = draw([
      { type: "stepper", name: "guests", label: "인원", value: 2, min: 1, max: 8, unit: "명" },
      {
        type: "tabs",
        items: [
          {
            title: "달걀",
            blocks: [{ type: "stat", label: "달걀", value: "=guests * 2", unit: "개" }],
          },
          {
            title: "빵",
            blocks: [{ type: "stat", label: "빵", value: "=guests * 3", unit: "쪽" }],
          },
        ],
      },
    ]);
    const value = () => root.querySelector('[role="tabpanel"] .desk-number-value')?.textContent;
    const more = part("stepper").querySelectorAll<HTMLButtonElement>("button")[1];
    expect(value()).toBe("4개");
    more?.click();
    expect(value()).toBe("6개");
    root.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]?.click();
    expect(value()).toBe("9쪽");
    // The tab that left stops listening; the one shown follows.
    more?.click();
    expect(value()).toBe("12쪽");
    root.querySelectorAll<HTMLButtonElement>('[role="tab"]')[0]?.click();
    expect(value()).toBe("8개");
    // The tabs are one element all along: a control that moves does not draw them anew.
    const tabs = root.querySelector(".desk-answer-tabs");
    more?.click();
    expect(root.querySelector(".desk-answer-tabs")).toBe(tabs);
    expect(value()).toBe("10개");
  });

  it("the slider's drawn track is filled as far as it stands, at its ends and between", () => {
    const { part, slide } = draw(savings);
    const at = () =>
      part("slider").querySelector<HTMLElement>(".desk-range")?.style.getPropertyValue("--at");
    expect(at()).toBe("0.2105");
    slide(100_000);
    expect(at()).toBe("0.0000");
    slide(2_000_000);
    expect(at()).toBe("1.0000");
    // Drawn again where the person left it, it is filled that far.
    const again = draw(savings, { "0": 1_050_000 });
    expect(again.part("slider").querySelector<HTMLInputElement>(".desk-range")?.value).toBe(
      "1100000",
    );
    expect(
      again
        .part("slider")
        .querySelector<HTMLElement>(".desk-range")
        ?.style.getPropertyValue("--at"),
    ).toBe("0.5263");
  });

  it("her own words laid out as parts are drawn as she said them, a line that starts with = too", () => {
    const hooks: Hooks = { words, locale: "ko-KR", did: () => {}, say: () => {} };
    const said = autoBlocks("이렇게 씁니다.\n\n셈: =3 + 4\n합계: =1 + 1");
    const [, rows] = renderBlocks(said, {}, hooks);
    expect([...(rows?.querySelectorAll("dd") ?? [])].map((dd) => dd.textContent)).toEqual([
      "=3 + 4",
      "=1 + 1",
    ]);
    // The same rows composed in a card are worked out.
    const [card] = renderBlocks(
      [{ type: "rows", items: [{ label: "셈", value: "=3 + 4" }] }],
      {},
      hooks,
    );
    expect(card?.querySelector("dd")?.textContent).toBe("7");
  });
});
