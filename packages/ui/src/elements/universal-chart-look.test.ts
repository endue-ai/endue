import type { UniversalData } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
// Before the elements: it installs the DOM they extend.
import "./test-dom";
import { type DeskUniversalViewSpec, defineElements } from "./index";
import { parseRules } from "./test-css";
import { focused, pointer, queryAll } from "./test-dom";
import { universalCss } from "./universal-css";

defineElements();

// The chart's look and how it moves (ADR 0888, ADR 0894): one position lit, a tag over it, marks
// that keep their shape at any width, and a chart whose values change that stays the same chart.
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const values = (list: number[], group?: string) =>
  list.map((value, i) => ({
    id: `${group ?? ""}${i}`,
    title: days[i],
    value,
    ...(group ? { group } : {}),
  }));
const data = (...entries: Array<Record<string, unknown>[]>) =>
  ({ entries: entries.flat() }) as unknown as UniversalData;

function mount(chart: "bar" | "line" | "sparkline", drawn: UniversalData) {
  const element = document.createElement("desk-universal-view");
  element.setAttribute("locale", "en-US");
  element.view = { type: "chart", options: { chart } } as DeskUniversalViewSpec;
  element.data = drawn;
  document.body.append(element);
  const root = element.shadowRoot as unknown as Element;
  const classed = (name: string) =>
    queryAll(root, (el) => (el.getAttribute("class") ?? "").split(" ").includes(name));
  const lit = () => classed("chart-col").findIndex((col) => col.hasAttribute("data-lit"));
  const tag = () => {
    const [box] = classed("chart-tag");
    return box?.hidden ? null : (box?.textContent ?? null);
  };
  return { element, classed, lit, tag };
}

/** The declarations of every rule that names `selector`, later ones over earlier. */
const rule = (selector: string) =>
  Object.assign(
    {},
    ...parseRules(universalCss)
      .filter((each) => each.selector.split(",").some((one) => one.trim() === selector))
      .map((each) => each.declarations),
  ) as Record<string, string>;

describe("desk-universal-view chart, one position lit", () => {
  it("lights the position the page names, and the one pointed at over it", () => {
    const { element, classed, lit, tag } = mount("bar", data(values([3, 5, 9, 4])));
    expect([lit(), tag()]).toEqual([-1, null]);
    element.setAttribute("highlight", "2");
    element.setAttribute("unit", "mm");
    expect([lit(), tag()]).toEqual([2, "Wed9mm"]);
    // A reader hears which it is, its name is lit under the plot, and nobody pressed it.
    const current = () => classed("chart-col").map((col) => col.getAttribute("aria-current"));
    expect(current()).toEqual([null, null, "true", null]);
    expect(classed("chart-label").map((name) => name.hasAttribute("data-lit"))).toEqual([
      false,
      false,
      true,
      false,
    ]);
    expect(element.point).toBeNull();
    const [mon] = classed("chart-col");
    if (!mon) throw new Error("no positions");
    pointer(mon, "pointerenter");
    expect([lit(), tag()]).toEqual([0, "Mon3mm"]);
    expect(current()).toEqual([null, null, "true", null]);
    pointer(mon, "pointerleave");
    expect([lit(), tag()]).toEqual([2, "Wed9mm"]);
    // A pick stands over the page's own.
    element.point = 1;
    expect(lit()).toBe(1);
  });

  it("lights none for an index that is no position", () => {
    const { element, lit } = mount("bar", data(values([3, 5])));
    for (const at of ["2", "-1", "1.5", "", "Mon"]) {
      element.setAttribute("highlight", at);
      expect(lit(), at).toBe(-1);
    }
    // The values it waited for come.
    element.setAttribute("highlight", "2");
    element.data = data(values([3, 5, 9]));
    expect(lit()).toBe(2);
  });

  it("the tag stands over one value and beside several, whole on the plot either way", () => {
    const at = (one: ReturnType<typeof mount>) =>
      one.classed("chart-tag")[0]?.getAttribute("style") ?? "";
    const bars = mount("bar", data(values([5, 10])));
    bars.element.setAttribute("highlight", "1");
    // Half as wide as the plot is each position: the second's middle is three quarters along.
    expect(at(bars)).toBe(
      "translate: clamp(0px, 75.00cqw - 50%, 100cqw - 100%) calc(-100.00cqh - var(--desk-space-2))",
    );
    const lines = mount("line", data(values([5, 10, 7], "Seoul"), values([1, 2, 3], "Busan")));
    lines.element.point = 0;
    expect(at(lines)).toBe(
      "translate: clamp(0px, 0.00cqw + 0.00cqw + var(--desk-space-2), 100cqw - 100%) 0px",
    );
    // Past the middle it stands on the other side, so it leaves the marks ahead in sight.
    lines.element.point = 2;
    expect(at(lines)).toBe(
      "translate: clamp(0px, 100.00cqw - 100% - (0.00cqw + var(--desk-space-2)), 100cqw - 100%) 0px",
    );
    expect(rule(".chart-plot")["container-type"]).toBe("size");
  });

  it("at rest a few values are not said: their tag would stand over the marks beside them", () => {
    const { element, classed, lit, tag } = mount(
      "line",
      data(values([5, 10, 7], "Seoul"), values([1, 2, 3], "Busan")),
    );
    element.setAttribute("highlight", "1");
    // The position is lit all the same, by the line through it and its dots.
    expect([lit(), tag(), classed("chart-cross")[0]?.hidden]).toEqual([1, null, false]);
    const [, tue] = classed("chart-col");
    if (!tue) throw new Error("no positions");
    pointer(tue, "pointerenter");
    expect(tag()).toBe("TueSeoul10Busan2");
    pointer(tue, "pointerleave");
    expect(tag()).toBeNull();
    // A pick is the person's: it stays said.
    element.point = 0;
    expect(tag()).toBe("MonSeoul5Busan1");
  });

  it("a value under zero is said over the zero line, not under the plot", () => {
    const { element, classed } = mount("bar", data(values([10, -10])));
    element.setAttribute("highlight", "1");
    expect(classed("chart-tag")[0]?.getAttribute("style")).toContain("calc(-50.00cqh");
  });

  it("the other bars step back to grey, whole again for more contrast", () => {
    const back = ".chart[data-lit] .chart-col:not([data-lit]) .bar";
    expect(rule(back).fill).toBe("var(--desk-input)");
    const more = /@media \(prefers-contrast: more\) \{\s*([^{]+)\{\s*fill-opacity: 1;/;
    expect(more.exec(universalCss)?.[1]?.trim()).toBe(back);
    // The desk's own high contrast too, which its page says on the root.
    expect(rule(`:host-context([data-contrast="high"]) ${back}`)["fill-opacity"]).toBe("1");
  });
});

describe("desk-universal-view chart, drawn in place", () => {
  it("other values move the marks there are; only a new position's come in", () => {
    const { element, classed } = mount("bar", data(values([3, 5, 9])));
    const before = classed("chart-bar");
    const [chart] = classed("chart");
    element.data = data(values([8, 2, 4, 6]));
    const after = classed("chart-bar");
    expect(after.slice(0, 3)).toEqual(before);
    expect(after).toHaveLength(4);
    expect(classed("chart")[0]).toBe(chart);
    expect(after[0]?.getAttribute("style")).toBe("bottom: 0.00%; height: 100.00%");
    // Fewer again: the last goes, the others are the same.
    element.data = data(values([1, 2]));
    expect(classed("chart-bar")).toEqual(before.slice(0, 2));
  });

  it("the focus and what is lit stay through a change, and go with a position that goes", () => {
    const { element, classed, lit, tag } = mount("bar", data(values([3, 5, 9])));
    const cols = classed("chart-col");
    cols[2]?.focus();
    element.data = data(values([3, 5, 7]));
    expect(focused()).toBe(cols[2]);
    expect([lit(), tag()]).toEqual([2, "Wed7"]);
    expect(cols.map((col) => col.getAttribute("tabindex"))).toEqual(["-1", "-1", "0"]);
    element.data = data(values([3, 5]));
    expect([lit(), tag()]).toEqual([-1, null]);
    expect(cols.slice(0, 2).map((col) => col.getAttribute("tabindex"))).toEqual(["0", "-1"]);
  });

  it("another kind, or other series, is another chart", () => {
    const { element, classed } = mount("bar", data(values([3, 5])));
    const [first] = classed("chart");
    element.data = data(values([3, 5], "Seoul"), values([1, 2], "Busan"));
    const [second] = classed("chart");
    expect(second).not.toBe(first);
    // A colour stays with the series it is: other names do not take over the marks.
    element.data = data(values([3, 5], "Seoul"), values([1, 2], "Daegu"));
    const [third] = classed("chart");
    expect(third).not.toBe(second);
    element.data = data(values([9, 8], "Seoul"), values([7, 6], "Daegu"));
    expect(classed("chart")[0]).toBe(third);
    element.view = { type: "chart", options: { chart: "line" } };
    expect(classed("chart")[0]).not.toBe(third);
    expect(classed("line")).toHaveLength(2);
  });

  it("a series that gains a value at a position stands in the series' order there", () => {
    const { element, classed } = mount("bar", data(values([3, 5], "Seoul"), values([1], "Busan")));
    const names = () =>
      classed("chart-col").map((col) =>
        queryAll(col, (el) => el.localName === "svg").map((el) => el.getAttribute("data-series")),
      );
    expect(names()).toEqual([["Seoul", "Busan"], ["Seoul"]]);
    element.data = data(values([3, 5], "Seoul"), values([1, 2], "Busan"));
    expect(names()).toEqual([
      ["Seoul", "Busan"],
      ["Seoul", "Busan"],
    ]);
  });

  it("the bars of a new chart rise one after another; one that joins them does not wait", () => {
    const { element, classed } = mount("bar", data(values([3, 5, 9])));
    const waits = () => classed("bar").map((bar) => bar.getAttribute("style"));
    expect(waits()).toEqual([
      null,
      "animation-delay: calc(var(--desk-motion-base) * 0.33)",
      "animation-delay: calc(var(--desk-motion-base) * 0.67)",
    ]);
    element.data = data(values([3, 5, 9, 4]));
    expect(waits()[3]).toBeNull();
    // Every move is over a motion token, which reduced motion makes nothing.
    const timed = parseRules(universalCss)
      .filter((each) => each.selector.includes("chart"))
      .flatMap(({ declarations: d }) => [d.animation, d.transition].filter(Boolean));
    expect(timed.length).toBeGreaterThan(5);
    for (const each of timed) expect(each).toContain("var(--desk-motion-");
  });
});

describe("desk-universal-view chart, its look", () => {
  it("over the plot stand the series' names, and the unit over the axis at the end", () => {
    const { element, classed } = mount("line", data(values([3], "Seoul"), values([7], "Busan")));
    const parts = () =>
      [...((classed("chart-head")[0]?.children ?? []) as unknown as Element[])].map((part) =>
        part.getAttribute("class"),
      );
    expect(parts()).toEqual(["chart-legend"]);
    element.setAttribute("unit", "mm");
    expect(parts()).toEqual(["chart-legend", "chart-unit"]);
    expect(classed("chart-unit")[0]?.textContent).toBe("mm");
    expect(rule(".chart-head").order).toBe("-1");
    // One series has no names to stand there; the line is kept, for the tag of a value at the top.
    const one = mount("bar", data(values([3, 5])));
    expect(one.classed("chart-legend")).toHaveLength(0);
    expect(one.classed("chart-head")[0]?.hidden).toBe(false);
  });

  it("one series is a line over its area, down to zero; several series and one point have none", () => {
    const one = mount("line", data(values([3, 9, 6])));
    const area = one.classed("area")[0]?.getAttribute("d") ?? "";
    expect(area.endsWith("L600.0,200.0L0.0,200.0Z")).toBe(true);
    const line = one.classed("line")[0]?.getAttribute("d") ?? "";
    expect(area.startsWith(line)).toBe(true);
    const several = mount("line", data(values([3, 5], "Seoul"), values([7, 2], "Busan")));
    expect(several.classed("area")).toHaveLength(0);
    expect(
      mount("line", data(values([3])))
        .classed("area")[0]
        ?.getAttribute("d"),
    ).toBe("");
    expect(mount("bar", data(values([3, 5]))).classed("area")).toHaveLength(0);
  });

  it("a line's last value has the dot that shows at rest, where a series ends early too", () => {
    const { classed } = mount("line", data(values([3, 5, 9], "Seoul"), values([7, 2], "Busan")));
    const last = classed("chart-dot").filter((dot) => dot.hasAttribute("data-last"));
    expect(last.map((dot) => dot.getAttribute("data-series"))).toEqual(["Busan", "Seoul"]);
    expect(classed("chart-dot")).toHaveLength(5);
  });

  it("one series takes the first chart colour, and a few each their own", () => {
    for (const [mark, property] of [
      ["bar", "fill"],
      ["area", "fill"],
      ["dot", "fill"],
      ["line", "stroke"],
    ] as const) {
      expect(rule(`.chart .${mark}`)[property], mark).toBe("var(--desk-chart-1)");
      if (mark === "area") continue;
      for (let n = 1; n <= 5; n += 1)
        expect(rule(`.chart .${mark}.series-${n}`)[property]).toBe(`var(--desk-chart-${n})`);
    }
  });

  it("a bar is slim at any width with air around it, and a small value still shows", () => {
    expect(rule(".chart-bar")).toMatchObject({ flex: "0 1 24px", "min-height": "2px" });
    expect(rule('.chart-bar[data-value="zero"]')["min-height"]).toBe("0");
    const corners = (n: number) => {
      const { classed } = mount("bar", data(Array.from({ length: n }, (_, i) => entry(i))));
      return classed("bar")[0]?.getAttribute("rx");
    };
    const entry = (i: number) => ({ id: `${i}`, title: `${i}`, value: i + 1 });
    expect([1, 8, 9, 16, 17, 40, 41, 200].map(corners)).toEqual([
      "8",
      "8",
      "5",
      "5",
      "3",
      "3",
      "1",
      "1",
    ]);
  });

  it("a sparkline is a line from its least to its most, a dot on its last, no axis", () => {
    const { classed } = mount("sparkline", data(values([100, 104, 102])));
    expect(classed("line")).toHaveLength(1);
    expect(classed("chart-dot")).toHaveLength(1);
    expect(classed("chart-tick")).toHaveLength(0);
    // 100 to 104 fills its height, with a little air: its rise is what it shows.
    const [first] =
      /M0\.0,([\d.]+)/.exec(classed("line")[0]?.getAttribute("d") ?? "")?.slice(1) ?? [];
    expect(Number(first)).toBeGreaterThan(170);
    expect(rule(".chart-spark").height).toBe("var(--desk-space-10)");
  });

  it("a picked position keeps an edge in forced colours", () => {
    const picked = parseRules(universalCss).filter(
      (each) => each.selector === '.chart-col[aria-pressed="true"]',
    );
    expect(picked.map((each) => each.declarations.outline)).toEqual(["2px solid currentcolor"]);
  });
});
