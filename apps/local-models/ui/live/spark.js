// A reading's recent values as a line, from zero up, its colour a chart token set as an attribute.
// Where a reading was missing, or nothing was read for a while, the line breaks.

const SVG = "http://www.w3.org/2000/svg";
const HEIGHT = 24;
/** The line's shortest span, and the longest time between two samples it crosses. */
const SHORTEST_MS = 60_000;
const APART_MS = 15_000;

/**
 * The line's path in a 100 by 24 box. A value with no neighbour is a dot.
 * @param {readonly { at: number, value: number | undefined }[]} points @param {number} now @param {number} spanMs
 */
export function pathOf(points, now, spanMs) {
  const shown = points.filter((p) => p.at >= now - spanMs && p.at <= now);
  const from = Math.min(shown[0]?.at ?? now, now - Math.min(SHORTEST_MS, spanMs));
  const most = Math.max(0, ...shown.map((p) => p.value ?? 0));
  const x = (/** @type {number} */ at) => (((at - from) / (now - from)) * 100).toFixed(2);
  const y = (/** @type {number} */ value) =>
    (HEIGHT - 1 - (most ? value / most : 0) * (HEIGHT - 2)).toFixed(2);
  let path = "";
  /** @type {number | undefined} */
  let last;
  for (const { at, value } of shown) {
    if (value === undefined) last = undefined;
    else {
      const joined = last !== undefined && at - last <= APART_MS;
      path += joined ? `L${x(at)} ${y(value)}` : `M${x(at)} ${y(value)}h.01`;
      last = at;
    }
  }
  return path;
}

/** @param {string} [color] */
export function createSpark(color = "var(--desk-chart-1)") {
  // icon: own (a reading's line, a drawing and not an icon of the set)
  const el = document.createElementNS(SVG, "svg");
  const line = document.createElementNS(SVG, "path");
  const attributes = {
    class: "lm-spark",
    role: "img",
    viewBox: `0 0 100 ${HEIGHT}`,
    preserveAspectRatio: "none",
  };
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  const stroke = {
    fill: "none",
    stroke: color,
    "stroke-width": "1.5",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "vector-effect": "non-scaling-stroke",
  };
  for (const [name, value] of Object.entries(stroke)) line.setAttribute(name, value);
  el.append(line);
  return {
    el,
    /**
     * @param {readonly { at: number, value: number | undefined }[]} points
     * @param {{ now: number, spanMs: number, label: string }} shown
     */
    draw(points, { now, spanMs, label }) {
      line.setAttribute("d", pathOf(points, now, spanMs));
      el.setAttribute("aria-label", label);
    },
  };
}
