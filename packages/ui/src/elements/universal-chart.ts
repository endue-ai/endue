// desk-universal-view's chart as DOM (ADR 0103, ADR 0637). A chart is read and pressed (ADR 0887):
// round values stand beside the plot, and a column per x position lights and says its values while
// it is pointed at, in focus or picked (`Pointing`). A chart whose values change is the same chart
// (ADR 0894): its marks glide to where they stand now, and only new ones come in.
import { type Axis, axisOf, type ChartModel } from "../universal";
import { element, reflect } from "./base";
import {
  along,
  barMark,
  dotMark,
  keyMark,
  lineMarks,
  placeBar,
  placeDot,
  share,
} from "./universal-chart-marks";
import {
  type ChartPick,
  type ChartView,
  Pointing,
  type Position,
  positionsOf,
} from "./universal-chart-pick";
import type { Drawing } from "./universal-draw";

/** Past this many x positions only some are named under the plot, about NAMES of them. */
const ALL_NAMED = 12;
const NAMES = 8;

type Series = Array<{ name: string; values: Array<number | null> }>;

/** The series of a chart, one series as a list of one with no name. */
const seriesIn = (model: ChartModel): Series =>
  model.series.length > 0
    ? model.series
    : [{ name: "", values: model.points.map((point) => point.value) }];

/** Bars, lines or a sparkline over the x positions, in the chart `pick` keeps while it fits. */
export function drawChart(
  model: ChartModel,
  d: Drawing,
  pick: ChartPick,
  locale?: string,
): HTMLElement {
  if (!pick.view?.fits(model))
    pick.view = model.kind === "sparkline" ? sparkline(model) : plot(model, pick);
  pick.view.draw(model, d, locale);
  return pick.view.root;
}

const box = (cls: string, attributes: Record<string, string> = {}) =>
  element("div", { class: cls, ...attributes });

/** Whether `model` has the kind and the series `first` had, each with its colour. */
const like = (first: ChartModel) => (model: ChartModel) =>
  model.kind === first.kind &&
  model.series.length === first.series.length &&
  model.series.every((s, k) => s.name === first.series[k]?.name);

/** The line alone over its area, from its least value to its most, a dot on its last. */
function sparkline(first: ChartModel): ChartView {
  const root = element("figure", { class: "chart", "data-chart": "sparkline" });
  const lines = lineMarks(seriesIn(first).map((s) => s.name));
  const plot = box("chart-spark", { role: "img" });
  const dot = first.series.length > 0 ? null : dotMark(0);
  plot.append(...lines.layers, ...(dot ? [dot] : []));
  root.append(plot);
  return {
    root,
    fits: like(first),
    draw(model, d, locale) {
      const series = seriesIn(model);
      // Its shape is what a sparkline shows: from its least to its most, with a little air.
      const values = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
      const [least, most] = [Math.min(...values), Math.max(...values)];
      const air = (most - least || 1) * 0.08;
      const axis: Axis = { min: least - air, max: most + air, ticks: [] };
      lines.place(
        series.map((s) => s.values),
        axis,
      );
      plot.setAttribute(
        "aria-label",
        saidOf(model, positionsOf(model, d.say("view.noGroup"), "", locale)),
      );
      const last = values.at(-1);
      if (dot && last !== undefined) placeDot(dot, last, axis, true);
    },
  };
}

/** Bars or lines with their values beside them, their names under them and a tag over the lit one. */
function plot(first: ChartModel, pick: ChartPick): ChartView {
  const line = first.kind === "line";
  const several = first.series.length > 0;
  const root = element("figure", { class: "chart", "data-chart": first.kind, "data-new": "" });
  if (several) root.setAttribute("data-several", "");
  const said = box("chart-said", { role: "img" });
  const grid = box("chart-grid", { "aria-hidden": "true" });
  const lines = line ? lineMarks(seriesIn(first).map((s) => s.name)) : null;
  const cross = line ? box("chart-cross", { "aria-hidden": "true" }) : null;
  const hits = box("chart-hits");
  const tag = box("chart-tag", { "aria-hidden": "true" });
  const area = box("chart-plot");
  area.append(said, grid, ...(cross ? [cross] : []), ...(lines?.layers ?? []), hits, tag);
  const ticks = box("chart-axis", { "aria-hidden": "true" });
  const names = box("chart-labels");
  const frame = box("chart-frame");
  frame.append(area, ticks, names);
  const head = box("chart-head");
  // After the plot in the document, as a reader takes them; over it on screen (`order`).
  root.append(frame, head);
  const pointing = new Pointing({ root, hits, names, tag, cross }, pick);
  let drawn = false;

  return {
    root,
    fits: like(first),
    draw(model, d, locale) {
      const positions = positionsOf(model, d.say("view.noGroup"), pick.unit, locale);
      const series = seriesIn(model);
      const axis = axisOf(model.min, model.max);
      const n = positions.length;
      said.setAttribute("aria-label", saidOf(model, positions));
      drawAxis(grid, ticks, axis, locale);
      lines?.place(
        series.map((s) => s.values),
        axis,
      );
      const lasts = series.map((s) =>
        s.values.reduce<number>((at, v, i) => (v === null ? at : i), -1),
      );
      pointing.columns(n).forEach((col, i) => {
        col.setAttribute("aria-label", positions[i]?.words ?? "");
        reflect(col, "data-at", line ? edge(i, n) : null);
        drawMarks(col, series, i, {
          make: (k) => (line ? dotMark(k) : barMark(k, drawn ? 0 : i / n)),
          place: (mark, value, k) =>
            line
              ? placeDot(mark, value, axis, lasts[k] === i)
              : placeBar(mark, value, axis, n * series.length),
        });
      });
      drawNames(names, positions, line);
      drawHead(head, model, pick.unit, d, line);
      pointing.draw(positions, (i) => ({
        x: line ? along(i, n) : (i + 0.5) / n,
        half: line ? 0 : 0.5 / n,
        y: several ? null : share(Math.max(positions[i]?.values[0]?.value ?? 0, 0), axis),
      }));
      drawn = n > 0;
    },
  };
}

/** Which edge of the plot a line's position `i` of `n` stands at: its first and last do. */
const edge = (i: number, n: number) =>
  n === 1 ? null : i === 0 ? "start" : i === n - 1 ? "end" : null;

/** The marks of position `i`: one per series that has a value there, in the series' order. */
function drawMarks(
  col: HTMLElement,
  series: Series,
  i: number,
  marks: {
    make(k: number): SVGElement;
    place(mark: Element, value: number, k: number): void;
  },
): void {
  const had = [...(col.children as Iterable<Element>)];
  const now = series.flatMap(({ name, values }, k) => {
    const value = values[i] ?? null;
    if (value === null) return [];
    let mark = had.find((each) => each.getAttribute("data-k") === String(k));
    if (!mark) {
      mark = marks.make(series.length > 1 ? k + 1 : 0);
      mark.setAttribute("data-k", String(k));
      if (name) mark.setAttribute("data-series", name);
    }
    marks.place(mark, value, k);
    return [mark];
  });
  // Marks that are all there already are not moved: they glide.
  if (now.length !== had.length || now.some((mark, at) => mark !== had[at]))
    col.replaceChildren(...now);
}

/** The round values from the most down, a hairline for each; the zero line is the stronger. */
function drawAxis(grid: HTMLElement, ticks: HTMLElement, axis: Axis, locale?: string): void {
  const short = tickFormat(axis.ticks, locale);
  const down = [...axis.ticks].reverse();
  grid.replaceChildren(
    ...down.map((tick) =>
      element("span", { class: "grid", ...(tick === 0 ? { "data-zero": "" } : {}) }),
    ),
  );
  ticks.replaceChildren(
    ...down.map((tick) => {
      const label = element("span", { class: "chart-tick" });
      label.textContent = short.format(tick);
      return label;
    }),
  );
}

/** Axis numbers said short (1.5K), with the digits the smallest step needs. */
function tickFormat(ticks: number[], locale?: string): Intl.NumberFormat {
  const digits = Math.max(2, ...ticks.map((tick) => String(tick).split(".")[1]?.length ?? 0));
  return new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: digits });
}

/**
 * The names under the plot, each with its words for a hover: one per x position, a line's first
 * and last at the plot's edges as their points are; from ALL_NAMED positions on about NAMES of
 * them, each where its position starts and as wide as the positions up to the next name.
 */
function drawNames(list: HTMLElement, positions: Position[], line: boolean): void {
  const n = positions.length;
  const every = n > ALL_NAMED ? Math.ceil(n / NAMES) : 1;
  const labels: HTMLElement[] = [];
  for (let i = 0; i < n; i += every) {
    const position = positions[i];
    if (!position) continue;
    const label = element("span", {
      class: "chart-label",
      title: position.words,
      "data-x": String(i),
    });
    if (every > 1) {
      label.setAttribute("data-at", "start");
      label.setAttribute("style", `flex-grow: ${Math.min(every, n - i)}`);
    } else reflect(label, "data-at", line ? edge(i, n) : null);
    label.textContent = position.label;
    labels.push(label);
  }
  list.replaceChildren(...labels);
}

/** Over the plot: the series by name with their colours, and the unit over the axis it counts in. */
function drawHead(head: HTMLElement, model: ChartModel, unit: string, d: Drawing, line: boolean) {
  const parts: HTMLElement[] = [];
  if (model.series.length > 0) parts.push(legend(model, d, line));
  if (unit) {
    const text = element("span", { class: "chart-unit" });
    text.textContent = unit;
    parts.push(text);
  }
  head.replaceChildren(...parts);
}

/** The series by name, each with its mark in small; the ones past the fifth are counted. */
function legend(model: ChartModel, d: Drawing, line: boolean): HTMLElement {
  const list = box("chart-legend");
  model.series.forEach((s, k) => {
    const item = element("span", { class: "chart-legend-item" });
    const name = element("span", { class: "chart-legend-name" });
    name.textContent = s.name;
    item.append(keyMark(k + 1, line), name);
    list.append(item);
  });
  if (model.more > 0) {
    const more = element("span", { class: "chart-legend-more" });
    more.textContent = d.say("view.chartMore").replace("{count}", String(model.more));
    list.append(more);
  }
  return list;
}

/** The whole chart in words, for a reader that takes the plot as one image. */
function saidOf(model: ChartModel, positions: Position[]): string {
  if (model.series.length === 0)
    return positions.map((p) => `${p.label}: ${p.values[0]?.value}`).join(", ");
  return model.series
    .map(
      (s) =>
        `${s.name}: ${model.categories.flatMap((c, i) => (s.values[i] === null ? [] : [`${c}: ${s.values[i]}`])).join(", ")}`,
    )
    .join("; ");
}
