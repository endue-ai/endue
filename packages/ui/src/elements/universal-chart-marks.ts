// The marks of desk-universal-view's chart (ADR 0637, ADR 0894): bars, lines, the area under one
// line and the dots on them. A bar is a small picture of its own in its position's column, so its
// corners keep their size at any width; a line is one picture stretched over the plot, its curve
// through every value and past none. A mark is placed by shares of the plot, and placed again in
// place when its value changes, so it glides from where it stood.
import type { Axis } from "../universal";

const SVG = "http://www.w3.org/2000/svg";
/** The plot a line is drawn in, before it is stretched over the plot's box. */
const W = 600;
const H = 200;

function svg(tag: string, attrs: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  return node;
}

/** The colour class of a series, from 1; one series has none and takes the first chart colour. */
const coloured = (mark: string, k: number) => (k > 0 ? `${mark} series-${k}` : mark);

/** How high `value` stands on the plot, from 0 at its foot to 1. */
export const share = (value: number, axis: Pick<Axis, "min" | "max">) =>
  (value - axis.min) / (axis.max - axis.min || 1);

const percent = (part: number) => `${(part * 100).toFixed(2)}%`;
const between = (value: number, axis: Axis) => Math.min(Math.max(value, axis.min), axis.max);

/** A bar's corner: smaller where many stand on the plot, which are thin before that. */
const corner = (count: number) => (count <= 8 ? 8 : count <= 16 ? 5 : count <= 40 ? 3 : 1);

/** A bar of series `k`, which rises after `wait` (0 to 1) of a moment. */
export function barMark(k: number, wait: number): SVGElement {
  const box = svg("svg", { class: "chart-bar", "aria-hidden": "true" });
  const bar = svg("rect", { class: coloured("bar", k), width: "100%" });
  if (wait > 0)
    bar.setAttribute(
      "style",
      `animation-delay: calc(var(--desk-motion-base) * ${wait.toFixed(2)})`,
    );
  box.append(bar);
  return box;
}

/** Stand a bar on the zero line, or hang it from there; `count` bars share the plot. */
export function placeBar(box: Element, value: number, axis: Axis, count: number): void {
  const zero = share(between(0, axis), axis);
  const at = share(value, axis);
  box.setAttribute(
    "style",
    `bottom: ${percent(Math.min(zero, at))}; height: ${percent(Math.abs(at - zero))}`,
  );
  box.setAttribute("data-value", value > 0 ? "over" : value < 0 ? "under" : "zero");
  box.children[0]?.setAttribute("rx", String(corner(count)));
}

/** A dot of series `k` in its halo. */
export function dotMark(k: number): SVGElement {
  const dot = svg("svg", { class: "chart-dot", viewBox: "0 0 16 16", "aria-hidden": "true" });
  const both = svg("g", { class: coloured("dot", k) });
  both.append(svg("circle", { class: "halo", cx: 8, cy: 8, r: 8 }));
  both.append(svg("circle", { cx: 8, cy: 8, r: 4 }));
  dot.append(both);
  return dot;
}

/** Stand a dot at its value's height; `last` shows it while no position is lit. */
export function placeDot(dot: Element, value: number, axis: Axis, last: boolean): void {
  dot.setAttribute("style", `top: ${percent(1 - share(value, axis))}`);
  if (last) dot.setAttribute("data-last", "");
  else dot.removeAttribute("data-last");
}

/** A series' key: a short stroke of its line, or a small block of its bar. */
export function keyMark(k: number, line: boolean): SVGElement {
  const [width, height] = line ? [12, 3] : [8, 8];
  const key = svg("svg", {
    class: "chart-swatch",
    viewBox: `0 0 ${width} ${height}`,
    width,
    height,
    "aria-hidden": "true",
  });
  key.append(svg("rect", { class: `key series-${k}`, width, height, rx: line ? 1.5 : 2.5 }));
  return key;
}

/** Where x position `i` of `n` stands on a line: the first and the last at the plot's edges. */
export const along = (i: number, n: number) => (n === 1 ? 0.5 : i / (n - 1));

type Point = readonly [x: number, y: number];

/**
 * A curve through `points`, in order of x: smooth, and between two values never above the higher
 * or under the lower (a monotone cubic), so it shows no value it was not given.
 */
export function curveOf(points: readonly Point[]): string {
  const at = (x: number, y: number) => `${x.toFixed(1)},${y.toFixed(1)}`;
  const n = points.length;
  const [first] = points;
  if (!first) return "";
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const of = (list: number[], i: number) => list[i] ?? 0;
  const runs = xs.slice(1).map((x, i) => x - of(xs, i) || 1);
  const rises = ys.slice(1).map((y, i) => (y - of(ys, i)) / of(runs, i));
  const inner = (i: number) => {
    const [before, after, left, right] = [
      of(rises, i - 1),
      of(rises, i),
      of(runs, i - 1),
      of(runs, i),
    ];
    const mean = (before * right + after * left) / (left + right);
    const least = Math.min(Math.abs(before), Math.abs(after), Math.abs(mean) / 2);
    return (Math.sign(before) + Math.sign(after)) * least;
  };
  const slopes = points.map((_, i) => {
    if (n < 3) return of(rises, 0);
    if (i === 0) return (3 * of(rises, 0) - inner(1)) / 2;
    if (i === n - 1) return (3 * of(rises, n - 2) - inner(n - 2)) / 2;
    return inner(i);
  });
  let path = `M${at(first[0], first[1])}`;
  for (let i = 1; i < n; i += 1) {
    const third = of(runs, i - 1) / 3;
    const out = at(of(xs, i - 1) + third, of(ys, i - 1) + of(slopes, i - 1) * third);
    const into = at(of(xs, i) - third, of(ys, i) - of(slopes, i) * third);
    path += `C${out} ${into} ${at(of(xs, i), of(ys, i))}`;
  }
  return path;
}

/** The lines of a chart, each in the picture they share, one line over its area. */
export interface Lines {
  /** The area's picture (one series only), then the lines'. */
  layers: SVGElement[];
  /** Draw each series through its values, past a position where it has none. */
  place(series: ReadonlyArray<ReadonlyArray<number | null>>, axis: Axis): void;
}

/** A line per series of `names`; one name is one series, in the first chart colour. */
export function lineMarks(names: readonly string[]): Lines {
  const layer = (cls: string) =>
    svg("svg", {
      class: cls,
      viewBox: `0 0 ${W} ${H}`,
      preserveAspectRatio: "none",
      "aria-hidden": "true",
    });
  const lines = layer("chart-lines");
  const several = names.length > 1;
  const paths = names.map((name, i) => {
    const path = svg("path", { class: coloured("line", several ? i + 1 : 0), fill: "none" });
    if (name) path.setAttribute("data-series", name);
    lines.append(path);
    return path;
  });
  // One series has room for the area between its line and zero, which a few would hide.
  const area = several ? null : svg("path", { class: "area" });
  const under = area ? layer("chart-area") : null;
  if (area) under?.append(area);
  return {
    layers: under ? [under, lines] : [lines],
    place(series, axis) {
      const y = (value: number) => H - share(value, axis) * H;
      series.forEach((values, k) => {
        const points = values.flatMap((value, i): Point[] =>
          value === null ? [] : [[along(i, values.length) * W, y(value)]],
        );
        const curve = curveOf(points);
        paths[k]?.setAttribute("d", curve);
        const [from, to] = [points[0], points.at(-1)];
        const floor = y(between(0, axis)).toFixed(1);
        const closed = `L${to?.[0].toFixed(1)},${floor}L${from?.[0].toFixed(1)},${floor}Z`;
        area?.setAttribute("d", points.length > 1 ? `${curve}${closed}` : "");
      });
    },
  };
}
