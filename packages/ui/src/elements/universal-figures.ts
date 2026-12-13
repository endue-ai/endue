// desk-universal-view's chart, stat and detail as DOM (ADR 0103). A chart is SVG in the theme's tokens: bars, a line, or a sparkline without labels; several series get a colour each and a legend (ADR 0637).
import { type ChartModel, type DetailModel, type StatModel, UNIVERSAL_ROLES } from "../universal";
import { element } from "./base";
import type { Drawing } from "./universal-draw";
import type { UiWord } from "./words";

const SVG = "http://www.w3.org/2000/svg";
const W = 600;
const H = 200;

function svg(tag: string, attrs: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  return node;
}

/** Bars, a line or a sparkline over the points, with each point's label and value for readers. */
export function drawChart(model: ChartModel, d: Drawing): HTMLElement {
  if (model.series.length > 0) return drawSeries(model, d);
  const root = element("figure", { class: "chart", "data-chart": model.kind });
  const labelOf = (p: ChartModel["points"][number]) => (p.key ? p.label : d.say("view.noGroup"));
  const y = scale(model);
  const plot = svg("svg", {
    viewBox: `0 0 ${W} ${H}`,
    preserveAspectRatio: "none",
    role: "img",
    "aria-label": model.points.map((p) => `${labelOf(p)}: ${p.value}`).join(", "),
  });
  const n = model.points.length;
  if (model.kind === "bar") {
    const step = W / Math.max(n, 1);
    model.points.forEach((point, i) => {
      plot.append(bar("bar", i * step + step * 0.15, step * 0.7, point.value, y, point.key));
    });
  } else if (n > 0) {
    const x = (i: number) => (n === 1 ? W / 2 : (i / (n - 1)) * W);
    const line = model.points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`);
    plot.append(svg("polyline", { class: "line", points: line.join(" "), fill: "none" }));
  }
  root.append(plot);
  if (model.kind !== "sparkline" && n > 0)
    root.append(labels(model.points.map((p) => [labelOf(p), `${labelOf(p)}: ${p.value}`])));
  return root;
}

/** Where a value sits on the plot's height. */
const scale = (model: ChartModel) => {
  const span = model.max - model.min || 1;
  return (value: number) => H - ((value - model.min) / span) * H;
};

/** One bar from 0 to `value`. */
function bar(
  cls: string,
  x: number,
  width: number,
  value: number,
  y: (value: number) => number,
  key: string,
): SVGElement {
  const height = Math.abs(y(value) - y(0)) || 1;
  return svg("rect", {
    class: cls,
    x,
    y: value >= 0 ? y(Math.max(value, 0)) : y(0),
    width,
    height,
    "data-key": key,
  });
}

/** The labels under the plot, one per point or category, each with its words for a hover. */
function labels(rows: Array<[string, string]>): HTMLElement {
  const list = element("div", { class: "chart-labels" });
  for (const [text, title] of rows) {
    const label = element("span", { class: "chart-label", title });
    label.textContent = text;
    list.append(label);
  }
  return list;
}

/**
 * Two to five series (ADR 0637): a group of bars per category, one per series, or a line per
 * series through the categories it has a value at; each series in the theme's chart-1 to chart-5,
 * named in the legend, which counts the series past the fifth.
 */
function drawSeries(model: ChartModel, d: Drawing): HTMLElement {
  const root = element("figure", { class: "chart", "data-chart": model.kind });
  const { categories, series } = model;
  const y = scale(model);
  const said = series.map(
    (s) =>
      `${s.name}: ${categories.flatMap((c, i) => (s.values[i] === null ? [] : [`${c}: ${s.values[i]}`])).join(", ")}`,
  );
  const plot = svg("svg", {
    viewBox: `0 0 ${W} ${H}`,
    preserveAspectRatio: "none",
    role: "img",
    "aria-label": said.join("; "),
  });
  const n = categories.length;
  const step = W / Math.max(n, 1);
  series.forEach((s, k) => {
    const cls = `series-${k + 1}`;
    if (model.kind === "bar") {
      const width = (step * 0.8) / series.length;
      s.values.forEach((value, i) => {
        if (value === null) return;
        const node = bar(`bar ${cls}`, i * step + step * 0.1 + k * width, width, value, y, "");
        node.setAttribute("data-key", categories[i] ?? "");
        node.setAttribute("data-series", s.name);
        plot.append(node);
      });
      return;
    }
    const x = (i: number) => (n === 1 ? W / 2 : (i / (n - 1)) * W);
    const line = s.values.flatMap((value, i) =>
      value === null ? [] : [`${x(i).toFixed(1)},${y(value).toFixed(1)}`],
    );
    plot.append(
      svg("polyline", {
        class: `line ${cls}`,
        points: line.join(" "),
        fill: "none",
        "data-series": s.name,
      }),
    );
  });
  root.append(plot);
  if (model.kind === "sparkline") return root;
  root.append(labels(categories.map((c) => [c, c])));
  const legend = element("div", { class: "chart-legend" });
  series.forEach((s, k) => {
    const item = element("span", { class: "chart-legend-item" });
    const swatch = svg("svg", { class: "chart-swatch", viewBox: "0 0 8 8", "aria-hidden": "true" });
    swatch.append(svg("circle", { class: `dot series-${k + 1}`, cx: 4, cy: 4, r: 4 }));
    const name = element("span", { class: "chart-legend-name" });
    name.textContent = s.name;
    item.append(swatch, name);
    legend.append(item);
  });
  if (model.more > 0) {
    const more = element("span", { class: "chart-legend-more" });
    more.textContent = d.say("view.chartMore").replace("{count}", String(model.more));
    legend.append(more);
  }
  root.append(legend);
  return root;
}

/** One number, large, or the view's empty text when there is nothing to show. */
export function drawStat(model: StatModel, empty?: string, locale?: string): HTMLElement {
  const root = element("div", { class: "stat", "data-aggregate": model.aggregate });
  const value = element("span", { class: "stat-value" });
  value.textContent = model.value === null ? "—" : model.value.toLocaleString(locale);
  root.append(value);
  if ((model.value === null || model.value === 0) && empty) {
    const note = element("span", { class: "stat-note" });
    note.textContent = empty;
    root.append(note);
  }
  return root;
}

const ROLES: ReadonlySet<string> = new Set<string>(UNIVERSAL_ROLES);

/** What the detail calls a role; a field of the entry's own is spelled out from its name. */
export const roleLabel = (d: Drawing) => (role: string) =>
  ROLES.has(role) ? d.say(`role.${role}` as UiWord) : undefined;

/** One entry: its title, then a label and a value per field. */
export function drawDetail(model: DetailModel, d: Drawing): HTMLElement {
  const root = element("div", { class: "detail" });
  if (!model.row) return root;
  const head = d.make(model.row, "div");
  head.setAttribute("class", "entry detail-head");
  const title = element("span", { class: "entry-title" });
  title.textContent = model.row.title || model.row.id || d.say("view.untitled");
  head.append(title);
  const list = element("dl", { class: "detail-fields" });
  for (const field of model.fields) {
    const term = element("dt");
    term.textContent = field.label;
    const value = element("dd");
    value.textContent = field.value;
    list.append(term, value);
  }
  root.append(head, list);
  return root;
}
