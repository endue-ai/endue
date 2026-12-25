import type { UniversalData } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
// Before the elements: it installs the DOM they extend.
import "./test-dom";
import { type DeskUniversalPointDetail, type DeskUniversalViewSpec, defineElements } from "./index";
import { parseRules } from "./test-css";
import { focused, pointer, press, queryAll } from "./test-dom";
import { universalCss } from "./universal-css";

defineElements();

// A chart of a few series (ADR 0637): a line or a group of bars per series, a legend naming them.
const rain: UniversalData = {
  entries: [
    { id: "s1", title: "Mon", group: "Seoul", value: 3 },
    { id: "b1", title: "Mon", group: "Busan", value: 7 },
    { id: "s2", title: "Tue", group: "Seoul", value: 5 },
    { id: "b3", title: "Wed", group: "Busan", value: 9 },
  ],
};

function mount(view: DeskUniversalViewSpec, data: UniversalData = rain) {
  const element = document.createElement("desk-universal-view");
  element.setAttribute("locale", "en-US");
  element.setAttribute("now", "2026-11-04T10:00:00+09:00");
  element.view = view;
  element.data = data;
  document.body.append(element);
  const root = element.shadowRoot as unknown as Element;
  const classed = (prefix: string) =>
    queryAll(root, (el) => (el.getAttribute("class") ?? "").startsWith(prefix));
  return { element, root, classed };
}

describe("desk-universal-view chart series", () => {
  it("two series draw a line each and a legend naming them", () => {
    const { root, classed } = mount({ type: "chart", options: { chart: "line" } });
    const lines = classed("line series-");
    expect(lines.map((el) => el.getAttribute("class"))).toEqual(["line series-1", "line series-2"]);
    expect(classed("chart-legend-name").map((el) => el.textContent)).toEqual(["Seoul", "Busan"]);
    const labels = queryAll(root, (el) => el.getAttribute("class") === "chart-label");
    expect(labels.map((el) => el.textContent)).toEqual(["Mon", "Tue", "Wed"]);
    const [image] = queryAll(root, (el) => el.getAttribute("role") === "img");
    const said = image?.getAttribute("aria-label") ?? "";
    expect(said).toContain("Seoul");
    expect(said).toContain("Mon: 3");
    expect(said).toContain("Wed: 9");
  });

  it("bars group per category, one per series", () => {
    const { classed } = mount({ type: "chart", options: { chart: "bar" } });
    // Seoul has no Wednesday and Busan no Tuesday: four bars.
    expect(classed("bar series-")).toHaveLength(4);
    const groups = classed("chart-col").map((col) =>
      queryAll(col, (el) => el.localName === "svg").map((el) => el.getAttribute("data-series")),
    );
    expect(groups).toEqual([["Seoul", "Busan"], ["Seoul"], ["Busan"]]);
    const colours = classed("bar series-").map((el) => el.getAttribute("class"));
    expect(colours).toEqual(["bar series-1", "bar series-2", "bar series-1", "bar series-2"]);
  });

  it("series colours come from the chart tokens", () => {
    for (let n = 1; n <= 5; n += 1) {
      const rule = new RegExp(`\\.series-${n}[^{]*\\{[^}]*var\\(--desk-chart-${n}\\)`);
      expect(universalCss, `series ${n}`).toMatch(rule);
    }
    const chartRules = universalCss
      .split("}")
      .filter((rule) => /\.(chart|series-)/.test(rule))
      .join("}");
    expect(chartRules).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  });
});

// A chart that is read and pressed (ADR 0887): a value axis, each x position's values said when it
// is pointed at or in focus, and a press that picks it.
const week: UniversalData = {
  entries: [
    { id: "m", title: "Mon", value: 3 },
    { id: "t", title: "Tue", value: 9 },
    { id: "w", title: "Wed", value: 1200 },
  ],
};

describe("desk-universal-view chart, read and pressed", () => {
  const text = (el: Element | undefined) => el?.textContent ?? "";

  it("has a value axis: round numbers from the most down, a hairline for each", () => {
    const { classed } = mount({ type: "chart", options: { chart: "bar" } });
    expect(classed("chart-tick").map(text)).toEqual(["10", "5", "0"]);
    // The zero line is told apart, for the bars to stand on.
    expect(classed("grid").map((line) => line.hasAttribute("data-zero"))).toEqual([
      false,
      false,
      true,
    ]);
    // Large values are said short, in the view's locale.
    const big = mount({ type: "chart", options: { chart: "bar" } }, week);
    expect(big.classed("chart-tick").map(text)).toEqual(["1.5K", "1K", "500", "0"]);
  });

  it("says an x position's values in a tag while it is pointed at, every series by name, with the unit", () => {
    const { element, classed } = mount({ type: "chart", options: { chart: "line" } });
    element.setAttribute("unit", "mm");
    const [mon, tue] = classed("chart-col");
    if (!mon || !tue) throw new Error("no x positions");
    expect(mon.getAttribute("aria-label")).toBe("Mon: Seoul 3, Busan 7 mm");
    expect(tue.getAttribute("aria-label")).toBe("Tue: Seoul 5 mm");
    const [tag] = classed("chart-tag");
    expect(tag?.hidden).toBe(true);
    pointer(mon, "pointerenter");
    expect(tag?.hidden).toBe(false);
    expect(classed("chart-tag-x").map(text)).toEqual(["Mon"]);
    expect(classed("chart-tag-row").map(text)).toEqual(["Seoul3mm", "Busan7mm"]);
    // A reader has the words on the column: the tag is for the eyes.
    expect(tag?.getAttribute("aria-hidden")).toBe("true");
    pointer(mon, "pointerleave");
    expect(tag?.hidden).toBe(true);
  });

  it("a press picks an x position and says so; a second press lets go of it", () => {
    const { element, classed } = mount({ type: "chart", options: { chart: "bar" } }, week);
    const heard: DeskUniversalPointDetail[] = [];
    element.addEventListener("desk-point", (event) =>
      heard.push((event as CustomEvent<DeskUniversalPointDetail>).detail),
    );
    const cols = classed("chart-col");
    cols[1]?.focus();
    cols[1]?.click();
    expect(cols.map((col) => col.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
    expect(element.point).toBe(1);
    expect(heard).toEqual([{ index: 1, label: "Tue", values: [{ value: 9 }], words: "Tue: 9" }]);
    // The picked one is said while nothing else is pointed at.
    expect(text(classed("chart-tag")[0])).toBe("Tue9");
    // Let go of whole: the focus the press left on it does not keep it lit.
    cols[1]?.click();
    expect(cols[1]?.getAttribute("aria-pressed")).toBe("false");
    expect(classed("chart-tag")[0]?.hidden).toBe(true);
    expect(element.point).toBeNull();
    expect(heard.at(-1)).toEqual({ index: null });
  });

  it("is one stop for Tab: arrows, Home and End move along the x positions, Enter picks", () => {
    const { element, classed } = mount({ type: "chart", options: { chart: "bar" } }, week);
    const cols = classed("chart-col");
    const said = () => text(classed("chart-tag")[0]);
    expect(cols.map((col) => col.getAttribute("tabindex"))).toEqual(["0", "-1", "-1"]);
    cols[0]?.focus();
    expect(said()).toBe("Mon3");
    expect(press("ArrowRight")).toBe(true);
    expect(focused()).toBe(cols[1]);
    press("End");
    expect(focused()).toBe(cols[2]);
    expect(said()).toBe("Wed1,200");
    press("ArrowRight");
    expect(focused()).toBe(cols[2]);
    press("Home");
    press("Enter");
    expect(element.point).toBe(0);
    // Escape lets go of the pick first; the key is the desk's to take after that.
    expect(press("Escape")).toBe(true);
    expect(element.point).toBeNull();
    expect(press("Escape")).toBe(false);
  });

  it("draws with the position the page says is picked, and forgets one the data no longer has", () => {
    const { element, classed } = mount({ type: "chart", options: { chart: "line" } });
    element.point = 2;
    expect(classed("chart-col").map((col) => col.getAttribute("aria-pressed"))).toEqual([
      "false",
      "false",
      "true",
    ]);
    element.data = { entries: rain.entries.slice(0, 2) };
    expect(element.point).toBeNull();
  });

  it("names a few x positions when there are many, each where its position starts", () => {
    const many: UniversalData = {
      entries: Array.from({ length: 30 }, (_, i) => ({
        id: `d${i}`,
        title: `D${i + 1}`,
        value: i,
      })),
    };
    const { root, classed } = mount({ type: "chart", options: { chart: "bar" } }, many);
    expect(classed("chart-col")).toHaveLength(30);
    const labels = queryAll(root, (el) => el.getAttribute("class") === "chart-label");
    expect(labels.map(text)).toEqual(["D1", "D5", "D9", "D13", "D17", "D21", "D25", "D29"]);
  });

  it("a sparkline stays a line: no axis, no positions", () => {
    const { classed } = mount({ type: "chart", options: { chart: "sparkline" } }, week);
    expect(classed("line")).toHaveLength(1);
    expect(classed("chart-tick")).toHaveLength(0);
    expect(classed("chart-col")).toHaveLength(0);
  });

  // The odd cases (docs/qa/TESTING.md): the edges of every count, repeats, values under zero,
  // long words and Korean on screen.
  it("names every x position up to twelve, and one position still has its axis and its column", () => {
    const of = (n: number): UniversalData => ({
      entries: Array.from({ length: n }, (_, i) => ({ id: `d${i}`, title: `D${i + 1}`, value: i })),
    });
    const named = (n: number) => {
      const { root } = mount({ type: "chart", options: { chart: "bar" } }, of(n));
      return queryAll(root, (el) => el.getAttribute("class") === "chart-label").length;
    };
    expect([named(1), named(12), named(13), named(200)]).toEqual([1, 12, 7, 8]);
    const one = mount({ type: "chart", options: { chart: "line" } }, of(1));
    expect(one.classed("chart-col")).toHaveLength(1);
    // One value of zero: a line above it, so the plot has a height to stand in.
    expect(one.classed("chart-tick").map(text)).toEqual(["1", "0"]);
    expect(
      mount({ type: "chart", options: { chart: "bar" } }, of(200)).classed("chart-col"),
    ).toHaveLength(200);
  });

  it("two positions of one name are two positions, each picked by itself", () => {
    const twice: UniversalData = {
      entries: [
        { id: "a", title: "Mon", value: 1 },
        { id: "b", title: "Mon", value: 2 },
      ],
    };
    const { element, classed } = mount({ type: "chart", options: { chart: "bar" } }, twice);
    const cols = classed("chart-col");
    expect(cols.map((col) => col.getAttribute("aria-label"))).toEqual(["Mon: 1", "Mon: 2"]);
    cols[1]?.click();
    expect(cols.map((col) => col.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    expect(element.point).toBe(1);
  });

  it("values under zero get an axis under zero, and a bar that hangs from the zero line", () => {
    const loss: UniversalData = {
      entries: [
        { id: "a", title: "Q1", value: 40 },
        { id: "b", title: "Q2", value: -30 },
        { id: "c", title: "Q3", value: 0 },
      ],
    };
    const { classed } = mount({ type: "chart", options: { chart: "bar" } }, loss);
    expect(classed("chart-tick").map(text)).toEqual(["40", "20", "0", "-20", "-40"]);
    const bars = classed("chart-bar").map((bar) => [
      bar.getAttribute("data-value"),
      bar.getAttribute("style"),
    ]);
    // Over -40..40 zero is half way up: 40 stands on it, -30 hangs three quarters of the way down.
    expect(bars).toEqual([
      ["over", "bottom: 50.00%; height: 50.00%"],
      ["under", "bottom: 12.50%; height: 37.50%"],
      ["zero", "bottom: 50.00%; height: 0.00%"],
    ]);
    expect(classed("chart-col")[1]?.getAttribute("aria-label")).toBe("Q2: -30");
  });

  it("says Korean names and numbers in the view's locale, and cuts a long line inside its box", () => {
    const ko: UniversalData = {
      entries: [
        { id: "a", title: "화요일", group: "서울특별시 강남구 역삼동", value: 15000 },
        { id: "b", title: "화요일", group: "부산", value: 2500.5 },
      ],
    };
    const element = document.createElement("desk-universal-view");
    element.setAttribute("locale", "ko-KR");
    element.setAttribute("unit", "걸음");
    element.view = { type: "chart", options: { chart: "bar" } };
    element.data = ko;
    document.body.append(element);
    const root = element.shadowRoot as unknown as Element;
    const classed = (prefix: string) =>
      queryAll(root, (el) => (el.getAttribute("class") ?? "").startsWith(prefix));
    expect(classed("chart-col")[0]?.getAttribute("aria-label")).toBe(
      "화요일: 서울특별시 강남구 역삼동 15,000, 부산 2,500.5 걸음",
    );
    expect(classed("chart-tick").map(text)).toEqual(["1.5만", "1만", "5천", "0"]);
    // jsdom and this DOM have no layout: the rules that keep a long line in its box are asserted.
    const rule = (selector: string) =>
      parseRules(universalCss).find((each) => each.selector === selector)?.declarations ?? {};
    expect(rule(".chart-label")).toMatchObject({
      overflow: "hidden",
      "text-overflow": "ellipsis",
      "white-space": "nowrap",
    });
    expect(rule(".chart-tag")).toMatchObject({ "max-width": "100%", "white-space": "nowrap" });
    expect(rule(".chart-frame")["grid-template-columns"]).toBe("minmax(0, 1fr) max-content");
    expect(rule(".chart-col")["min-width"]).toBe("0");
  });
});
