// Generation speed against peak memory: a point for each finished record, up is faster and left is
// lighter, drawn in the chart's tokens at the width there is. Its rows are a table for screen readers,
// and each point says its own on hover.
import { fill, h } from "../dom.js";

/** @typedef {{ name: string, speed: number, memory: number, cells: string[] }} Point */

const SVG = "http://www.w3.org/2000/svg";
const HEIGHT = 240;
const PAD = { top: 28, right: 16, bottom: 44, left: 40 };
const TICKS = 4;
/** More points than this carry no name: the pointer asks. */
const NAMED = 8;
/** About what a letter of a name takes, to keep names apart. */
const LETTER = 6.5;
const GIB = 1024 ** 3;

/** @param {string} name @param {Record<string, string | number>} attributes @param {string} [text] */
function svg(name, attributes, text) {
  const el = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, String(value));
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Round steps from 0 past the largest value. @param {number} most */
export function ticksOf(most) {
  const rough = Math.max(most, 1e-9) / TICKS;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = power * ([1, 2, 2.5, 5].find((n) => n * power >= rough) ?? 10);
  const count = Math.ceil(most / step - 1e-9) || 1;
  return Array.from({ length: count + 1 }, (_, i) => Number((i * step).toPrecision(6)));
}

/**
 * @param {{ tip: ReturnType<typeof import("../live/tip.js").createTip> }} deps
 */
export function createChart({ tip }) {
  // icon: own (the chart itself, a drawing and not an icon of the set)
  const plot = svg("svg", { class: "lm-chart", role: "img" });
  const table = h("table.sr-only");
  const host = h("div.lm-chart-host");
  host.append(plot, table);
  /** @type {{ points: Point[], label: string, x: string, y: string } | undefined} */
  let shown;

  function draw() {
    if (!shown) return;
    const { points, label, x: xName, y: yName } = shown;
    const width = host.clientWidth || 640;
    for (const [key, value] of Object.entries({ width, height: HEIGHT, "aria-label": label }))
      plot.setAttribute(key, String(value));
    plot.setAttribute("viewBox", `0 0 ${width} ${HEIGHT}`);
    plot.replaceChildren();
    const xs = ticksOf(Math.max(...points.map((p) => p.memory / GIB)));
    const ys = ticksOf(Math.max(...points.map((p) => p.speed)));
    const [right, bottom] = [width - PAD.right, HEIGHT - PAD.bottom];
    const x = (/** @type {number} */ v) => PAD.left + (v / (xs.at(-1) ?? 1)) * (right - PAD.left);
    const y = (/** @type {number} */ v) => bottom - (v / (ys.at(-1) ?? 1)) * (bottom - PAD.top);
    for (const v of ys) {
      plot.append(
        svg("line", { class: "lm-chart-grid", x1: PAD.left, x2: right, y1: y(v), y2: y(v) }),
      );
      plot.append(svg("text", { x: PAD.left - 8, y: y(v) + 4, "text-anchor": "end" }, String(v)));
    }
    for (const v of xs)
      plot.append(svg("text", { x: x(v), y: bottom + 18, "text-anchor": "middle" }, String(v)));
    plot.append(svg("text", { x: 0, y: 12 }, yName));
    plot.append(svg("text", { x: right, y: HEIGHT - 6, "text-anchor": "end" }, xName));

    /** @type {{ from: number, to: number, y: number }[]} */
    const names = [];
    const marks = points.map((point) => {
      const [cx, cy] = [x(point.memory / GIB), y(point.speed)];
      // A name goes beside its point where no other name is.
      const long = point.name.length * LETTER;
      const from = cx + 10 + long > width ? cx - 10 - long : cx + 10;
      const free = names.every(
        (n) => Math.abs(n.y - cy) > 14 || from > n.to || from + long < n.from,
      );
      if (points.length <= NAMED && free && from >= 0) {
        names.push({ from, to: from + long, y: cy });
        const anchor = from > cx ? "start" : "end";
        const at = { x: from > cx ? cx + 10 : cx - 10, y: cy + 4, "text-anchor": anchor };
        plot.append(svg("text", { class: "lm-chart-name", ...at }, point.name));
      }
      const mark = svg("circle", { cx, cy, r: 5, fill: "var(--desk-chart-1)" });
      const near = svg("g", { class: "lm-chart-mark" });
      // Where the pointer reaches it: more than the mark.
      near.append(
        svg("rect", { x: cx - 12, y: cy - 12, width: 24, height: 24, fill: "none" }),
        mark,
      );
      tip.attach(/** @type {any} */ (near), () => point.cells.join(" · "));
      return near;
    });
    plot.append(...marks);
    tip.refresh();
  }

  if (typeof ResizeObserver === "function") {
    let last = 0;
    new ResizeObserver(() => {
      if (host.clientWidth === last) return;
      last = host.clientWidth;
      draw();
    }).observe(host);
  }

  return {
    el: host,
    /** @param {{ points: Point[], head: string[], label: string, x: string, y: string }} what */
    show({ head, ...what }) {
      shown = what;
      const row = (/** @type {"th" | "td"} */ cell, /** @type {string[]} */ texts) =>
        h(
          "tr",
          null,
          texts.map((text) => h(cell, null, text)),
        );
      fill(
        table,
        h("caption", null, what.label),
        h("thead", null, row("th", head)),
        h(
          "tbody",
          null,
          what.points.map(({ cells }) => row("td", cells)),
        ),
      );
      draw();
    },
  };
}
