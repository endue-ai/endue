import type { UniversalData } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
// Before the elements: it installs the DOM they extend.
import "./test-dom";
import { type DeskUniversalViewSpec, defineElements } from "./index";
import { queryAll } from "./test-dom";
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
  return { root, classed };
}

describe("desk-universal-view chart series", () => {
  it("two series draw a line each and a legend naming them", () => {
    const { root, classed } = mount({ type: "chart", options: { chart: "line" } });
    const lines = classed("line series-");
    expect(lines.map((el) => el.getAttribute("class"))).toEqual(["line series-1", "line series-2"]);
    expect(classed("chart-legend-name").map((el) => el.textContent)).toEqual(["Seoul", "Busan"]);
    const labels = queryAll(root, (el) => el.getAttribute("class") === "chart-label");
    expect(labels.map((el) => el.textContent)).toEqual(["Mon", "Tue", "Wed"]);
    const svg = queryAll(root, (el) => el.localName === "svg")[0];
    const said = svg?.getAttribute("aria-label") ?? "";
    expect(said).toContain("Seoul");
    expect(said).toContain("Mon: 3");
    expect(said).toContain("Wed: 9");
  });

  it("bars group per category, one per series", () => {
    const { classed } = mount({ type: "chart", options: { chart: "bar" } });
    const bars = classed("bar series-");
    // Seoul has no Wednesday and Busan no Tuesday: four bars.
    expect(bars).toHaveLength(4);
    const at = (series: string, category: string) =>
      bars.find(
        (el) =>
          el.getAttribute("data-series") === series && el.getAttribute("data-key") === category,
      );
    const seoul = Number(at("Seoul", "Mon")?.getAttribute("x"));
    const busan = Number(at("Busan", "Mon")?.getAttribute("x"));
    const tuesday = Number(at("Seoul", "Tue")?.getAttribute("x"));
    expect(seoul).toBeLessThan(busan);
    expect(busan).toBeLessThan(tuesday);
    expect(at("Seoul", "Mon")?.getAttribute("class")).toBe("bar series-1");
    expect(at("Busan", "Wed")?.getAttribute("class")).toBe("bar series-2");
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
