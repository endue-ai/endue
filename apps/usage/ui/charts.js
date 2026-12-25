// The charts, on chart tokens: a ring per limit window and a bar stacked by kind of token as SVG, and
// the grid of days and hours as cells of a CSS grid. A program is a chart colour and its letters,
// never a logo.
import { el, svg } from "./dom.js";
import { KINDS } from "./history.js";

/** Each program's chart colour, and each kind of token's. */
export const PROGRAM = /** @type {Record<string, string>} */ ({ claude: "1", codex: "4" });
export const KIND = /** @type {Record<string, string>} */ ({
  input: "2",
  output: "3",
  cacheRead: "5",
  cacheWrite: "6",
});
export const chart = (/** @type {string} */ n) => `var(--desk-chart-${n})`;
export const programColour = (/** @type {string} */ agent) => chart(PROGRAM[agent] ?? "7");

const SIZE = 80;
const RADIUS = 34;
const AROUND = 2 * Math.PI * RADIUS;

/**
 * A ring: the used part as the arc, a tick where an even pace would be by now. A stale window is
 * hollow: its arc is a thin line. `set` moves the arc, for motion.
 * @param {Document} doc
 * @param {{ agent: string, tick: number | undefined, hollow: boolean }} o
 */
export function ring(doc, { agent, tick, hollow }) {
  const root = svg(doc, "svg", {
    class: "ring",
    viewBox: `0 0 ${SIZE} ${SIZE}`,
    "aria-hidden": "true",
    "data-hollow": hollow,
  });
  const centre = SIZE / 2;
  const circle = (/** @type {string} */ name) =>
    svg(doc, "circle", { class: name, cx: centre, cy: centre, r: RADIUS, fill: "none" });
  const track = circle("track");
  const arc = circle("arc");
  arc.setAttribute("transform", `rotate(-90 ${centre} ${centre})`);
  arc.setAttribute("data-mark", "");
  arc.style.setProperty("--mark", programColour(agent));
  root.append(track, arc);
  if (tick !== undefined) {
    const angle = tick * 2 * Math.PI - Math.PI / 2;
    const at = (/** @type {number} */ r) => [
      centre + r * Math.cos(angle),
      centre + r * Math.sin(angle),
    ];
    const [[x1, y1], [x2, y2]] = [at(RADIUS - 7), at(RADIUS + 7)];
    root.append(svg(doc, "line", { class: "tick", x1, y1, x2, y2 }));
  }
  return {
    root,
    /** Show `percent` of the ring, or none. @param {number | undefined} percent */
    set(percent) {
      const part = ((percent ?? 0) / 100) * AROUND;
      arc.setAttribute("stroke-dasharray", `${part.toFixed(2)} ${AROUND.toFixed(2)}`);
      arc.setAttribute("data-value", percent === undefined ? "" : String(percent));
    },
  };
}

/**
 * A bar stacked by kind of token, as long as its total against the longest. `set` scales it.
 * @param {Document} doc
 * @param {import("./history.js").Bar} bar
 */
export function stacked(doc, bar) {
  const root = svg(doc, "svg", {
    class: "stack",
    viewBox: "0 0 100 8",
    preserveAspectRatio: "none",
    "aria-hidden": "true",
  });
  const parts = KINDS.map((kind) => {
    const rect = svg(doc, "rect", { y: 0, height: 8, "data-mark": "", "data-kind": kind });
    rect.style.setProperty("--mark", chart(KIND[kind] ?? "7"));
    root.append(rect);
    return { kind, rect };
  });
  return {
    root,
    /** The bar's length as a share of the longest, from 0 to 1. @param {number} share */
    set(share) {
      let x = 0;
      for (const { kind, rect } of parts) {
        const width = bar.total > 0 ? (bar.kinds[kind] / bar.total) * share * 100 : 0;
        rect.setAttribute("x", x.toFixed(3));
        rect.setAttribute("width", width.toFixed(3));
        x += width;
      }
      root.setAttribute("data-value", String(share));
    },
  };
}

/** The hours the grid's axis names. */
const AXIS = [0, 6, 12, 18];

/**
 * The grid of days (rows) and hours (columns), as cells in a CSS grid: each cell as strong as its
 * tokens against the most, each row named by its day in a column as wide as the longest name, so a
 * day's name never runs under the cells in any language, and an axis of hours under them. Hovering a
 * cell says its hour and its tokens; the hours still to come today are drawn hollow.
 * @param {Document} doc
 * @param {ReturnType<typeof import("./history.js").heat>} heat
 * @param {{
 *   day: (day: Date) => string, hour: (at: number) => string,
 *   tip: (at: number, tokens: number) => string, now: number,
 * }} say
 */
export function grid(doc, heat, say) {
  const root = el(doc, "div", { class: "grid", "aria-hidden": "true" });
  heat.cells.forEach((line, row) => {
    const day = /** @type {Date} */ (heat.days[row]);
    root.append(el(doc, "span", { class: "day" }, say.day(day)));
    line.forEach((tokens, hour) => {
      const at = new Date(day).setHours(hour);
      const cell = el(doc, "span", {
        class: tokens > 0 ? "cell" : at > say.now ? "cell later" : "cell nil",
        "data-tokens": tokens,
        "data-mark": tokens > 0,
        "data-tip": at > say.now ? undefined : say.tip(at, tokens),
      });
      if (tokens > 0) {
        cell.style.setProperty("--mark", chart("1"));
        cell.style.setProperty("--level", (0.2 + (0.8 * tokens) / heat.most).toFixed(3));
      }
      root.append(cell);
    });
  });
  const first = /** @type {Date | undefined} */ (heat.days[0]) ?? new Date(say.now);
  root.append(
    el(doc, "span", { class: "axis-gap" }),
    ...AXIS.map((hour) =>
      el(doc, "span", { class: "hour" }, say.hour(new Date(first).setHours(hour))),
    ),
  );
  return root;
}
