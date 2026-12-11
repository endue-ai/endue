// The charts, as SVG on chart tokens: a ring per limit window, a bar stacked by kind of token, and
// the grid of days and hours. A program is a chart colour and its letters, never a logo.
import { svg } from "./dom.js";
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

const CELL = 12;
const GAP = 2;
const LEFT = 44;

/**
 * The grid of days (rows) and hours (columns), each cell as strong as its tokens against the most,
 * each row named by its day.
 * @param {Document} doc
 * @param {ReturnType<typeof import("./history.js").heat>} heat
 * @param {(day: Date) => string} name
 */
export function grid(doc, heat, name) {
  const width = LEFT + 24 * (CELL + GAP);
  const height = heat.days.length * (CELL + GAP);
  const root = svg(doc, "svg", {
    class: "grid",
    viewBox: `0 0 ${width} ${height}`,
    "aria-hidden": "true",
  });
  heat.cells.forEach((line, day) => {
    const label = svg(doc, "text", { class: "day", x: 0, y: day * (CELL + GAP) + CELL - 2 });
    label.textContent = name(/** @type {Date} */ (heat.days[day]));
    root.append(label);
    line.forEach((tokens, hour) => {
      const rect = svg(doc, "rect", {
        x: LEFT + hour * (CELL + GAP),
        y: day * (CELL + GAP),
        width: CELL,
        height: CELL,
        rx: 2,
        "data-tokens": tokens,
        "data-mark": tokens > 0,
      });
      if (tokens > 0) {
        rect.style.setProperty("--mark", chart("1"));
        rect.setAttribute("fill-opacity", (0.2 + (0.8 * tokens) / heat.most).toFixed(3));
      } else rect.setAttribute("class", "nil");
      root.append(rect);
    });
  });
  return root;
}
