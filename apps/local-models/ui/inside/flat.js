// Inside as a flat diagram, where the page has neither WebGPU nor WebGL2: the same parts as the 3D
// scene, bottom to top, each a rectangle as wide as its extent in its type's chart colour (an outline
// where nobody stated it), with the same click to its card; pulses as lines that climb, the flow as
// a band, the context as an arc under the stack. SVG, drawn on the theme's tokens.

const SVG = "http://www.w3.org/2000/svg";
const W = 200;
const GAP = 1;

/**
 * @typedef {import("./parts.js").Part} Part
 * @typedef {import("./parts.js").Scene} Scene
 * @typedef {{ climbing: number[], flow: number, fill: number, lit?: string }} Live
 */

/** @param {string} name @param {Record<string, string | number>} attrs */
function el(name, attrs = {}) {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/**
 * @param {Scene} scene
 * @param {{ onPick: (part: Part) => void, name: (part: Part) => string }} o
 */
export function createFlat(scene, { onPick, name }) {
  const blocks = Math.max(1, scene.blocks);
  const row = Math.min(28, Math.max(6, 360 / blocks));
  const base = 34;
  const top = base + 14 + blocks * row;
  const height = top + 18;
  // icon: own (the diagram itself, a drawing and not an icon of the set)
  const svg = el("svg", { class: "lm-in-flat", viewBox: `0 0 ${W} ${height}`, role: "img" });
  const y = (/** @type {number} */ up) => height - up;
  /** @type {Map<string, SVGElement>} */
  const shapes = new Map();
  /** @param {Part} part @param {number} x @param {number} up @param {number} w @param {number} h */
  function rect(part, x, up, w, h) {
    const g = el("g", { "data-part": part.id, class: "lm-in-shape" });
    const r = el("rect", {
      x,
      y: y(up + h),
      width: Math.max(0.5, w),
      height: Math.max(0.5, h),
      rx: 0.6,
    });
    if (part.stated && part.color) r.setAttribute("fill", `var(--desk-chart-${part.color})`);
    else if (part.stated) r.setAttribute("fill", "var(--desk-text-muted)");
    else
      for (const [k, v] of Object.entries({
        fill: "none",
        stroke: "var(--desk-text-muted)",
        "stroke-dasharray": "2 1.5",
        "stroke-width": 0.6,
      }))
        r.setAttribute(k, String(v));
    const title = el("title");
    title.textContent = name(part);
    g.append(title, r);
    if (part.type && h >= 9) {
      const label = el("text", {
        x: x + w / 2,
        y: y(up + h / 2) + 2.5,
        "text-anchor": "middle",
        // The diagram's own label, in its viewBox's units: it grows and shrinks with the drawing.
        "font-size": 5.5,
        class: "lm-in-type",
      });
      label.textContent = part.type;
      g.append(label);
    }
    g.addEventListener("click", () => onPick(part));
    shapes.set(part.id, g);
    svg.append(g);
  }
  for (const part of scene.parts) {
    const e = part.extent;
    const at = part.block ?? 0;
    const up = base + 14 + at * row;
    const w = (W - 40) * e;
    if (part.kind === "embedding") rect(part, (W - 40 - w) / 2, base, w, 10);
    else if (part.kind === "output") rect(part, (W - 40 - w) / 2, top, w, 10);
    else if (part.kind === "other") rect(part, W - 34, base, 30 * e, 10);
    else if (part.kind === "norm") rect(part, (W - 40 - w) / 2, up, w, Math.max(0.6, row * 0.12));
    else if (part.kind === "attention")
      rect(part, (W - 40) / 2 - w / 2, up + row * 0.18, w / 2 - GAP, row * 0.7);
    else rect(part, (W - 40) / 2 + GAP, up + row * 0.18, w / 2 - GAP, row * 0.7);
  }
  const ring = el("path", { class: "lm-in-ring", fill: "none", "stroke-width": 3 });
  const pulses = el("g", { class: "lm-in-pulses" });
  const flow = el("rect", {
    class: "lm-in-flowband",
    x: (W - 40) / 2 - 3,
    y: y(top),
    width: 6,
    height: top - base,
  });
  svg.append(ring, pulses, flow);

  /** An arc under the stack, as full as the context. @param {number} fill */
  function arc(fill) {
    const cx = (W - 40) / 2;
    const r = 18;
    const a = Math.PI * Math.min(1, Math.max(0, fill));
    const x = cx - r * Math.cos(a);
    const ty = y(base / 2) - r * Math.sin(a) * 0.35;
    return fill > 0
      ? `M${cx - r} ${y(base / 2)} A${r} ${r * 0.35} 0 0 1 ${x.toFixed(2)} ${ty.toFixed(2)}`
      : "";
  }

  return {
    el: svg,
    /** @param {Live} live */
    draw(live) {
      ring.setAttribute("d", arc(live.fill));
      pulses.replaceChildren(
        ...live.climbing.map((up) =>
          el("line", {
            x1: 4,
            x2: W - 44,
            y1: y(base + up * (top - base)),
            y2: y(base + up * (top - base)),
          }),
        ),
      );
      flow.setAttribute("opacity", String(live.flow ? 0.15 + 0.7 * live.flow : 0));
      for (const [id, g] of shapes) g.toggleAttribute("data-lit", id === live.lit);
      return 1;
    },
    /** The part ids in the diagram, in its order. */
    ids: () => [...shapes.keys()],
    close() {
      svg.remove();
    },
  };
}
