// Where each part of a scene stands in space, y up: the prompt's tokens at the bottom, the embedding
// table, one slab per block (its attention heads as a row of cells, its feed-forward layer, its
// norms as a thin plate under them), the output on top, Other beside the stack, and the context ring
// around the base. Boxes are centres and sizes; the drawing modes read them, never the scene.

/**
 * @typedef {import("./parts.js").Part} Part
 * @typedef {import("./parts.js").Scene} Scene
 * @typedef {[number, number, number]} Vec3
 * @typedef {{ part: Part, center: Vec3, size: Vec3 }} Box
 * @typedef {{
 *   boxes: Box[],
 *   cells: Box[],
 *   bottom: number,
 *   top: number,
 *   radius: number,
 *   min: Vec3,
 *   max: Vec3,
 * }} Layout `cells` are the attention parts' head cells; `bottom` and `top` bound the stack.
 */

/** The widest part, the deepest, and the stack's height. */
export const WIDTH = 10;
export const DEPTH = 6;
const STACK = 24;
const BASE = 0.6;

/** @param {number} n @param {number} lo @param {number} hi */
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** @param {Scene} scene @returns {Layout} */
export function layoutOf(scene) {
  const blocks = Math.max(1, scene.blocks);
  const pitch = clamp(STACK / blocks, 0.25, 2.5);
  const slab = pitch * 0.72;
  /** @type {Box[]} */
  const boxes = [];
  /** @type {Box[]} */
  const cells = [];
  const top = BASE + blocks * pitch;
  /** @param {Part} part @param {Vec3} center @param {Vec3} size */
  const box = (part, center, size) => boxes.push({ part, center, size });
  for (const part of scene.parts) {
    const e = part.extent;
    const at = part.block ?? 0;
    const y = BASE + at * pitch;
    if (part.kind === "embedding") box(part, [0, 0, 0], [WIDTH * e, BASE * 0.7, DEPTH * e]);
    else if (part.kind === "output")
      box(part, [0, top + 0.5, 0], [WIDTH * e, BASE * 0.7, DEPTH * e]);
    else if (part.kind === "other") box(part, [WIDTH * 0.75 + 1, 0, 0], [2 * e, BASE * 0.7, 2 * e]);
    else if (part.kind === "norm")
      box(part, [0, y + slab * 0.08, 0], [WIDTH * e, slab * 0.12, DEPTH * e]);
    else if (part.kind === "ffn")
      box(part, [0, y + slab * 0.6, DEPTH / 4], [WIDTH * e, slab * 0.8, (DEPTH / 2) * e * 0.9]);
    else {
      const width = WIDTH * e;
      const depth = (DEPTH / 2) * e * 0.9;
      const center = /** @type {Vec3} */ ([0, y + slab * 0.6, -DEPTH / 4]);
      box(part, center, [width, slab * 0.8, depth]);
      const heads = part.heads ?? 0;
      for (let h = 0; h < heads; h++)
        cells.push({
          part,
          center: [-width / 2 + (width / heads) * (h + 0.5), center[1], center[2]],
          size: [(width / heads) * 0.78, slab * 0.8, depth],
        });
    }
  }
  const radius = Math.hypot(WIDTH, DEPTH) / 2 + 1.5;
  return {
    boxes,
    cells,
    bottom: 0,
    top: top + 0.5,
    radius,
    min: [-radius, -2, -radius],
    max: [radius, top + 1.5, radius],
  };
}

/** The prompt's tokens shown as cubes under the stack, at most this many. */
export const TOKENS_SHOWN = 16;
/** The context ring's segments. */
export const RING_SEGMENTS = 48;

/**
 * The boxes that move: the prompt's tokens, the ring (lit up to `fill`), the pulses climbing and the
 * flow, each as a centre and size.
 * @param {Layout} layout
 * @param {{ tokens: number, fill: number, climbing: number[], flow: number }} live
 */
export function liveBoxes(layout, live) {
  const shown = Math.min(TOKENS_SHOWN, live.tokens);
  const tokens = Array.from({ length: shown }, (_, i) => ({
    center: /** @type {Vec3} */ ([(i - (shown - 1) / 2) * 0.6, -1.1, DEPTH / 2]),
    size: /** @type {Vec3} */ ([0.45, 0.45, 0.45]),
  }));
  const lit = Math.round(clamp(live.fill, 0, 1) * RING_SEGMENTS);
  const ring = Array.from({ length: RING_SEGMENTS }, (_, i) => {
    const a = (i / RING_SEGMENTS) * Math.PI * 2;
    return {
      center: /** @type {Vec3} */ ([
        Math.cos(a) * layout.radius,
        -0.3,
        Math.sin(a) * layout.radius,
      ]),
      size: /** @type {Vec3} */ ([0.5, 0.2, 0.5]),
      lit: i < lit,
    };
  });
  const span = layout.top - layout.bottom;
  const pulses = live.climbing.map((up) => ({
    center: /** @type {Vec3} */ ([0, layout.bottom + up * span, 0]),
    size: /** @type {Vec3} */ ([WIDTH * 1.04, 0.12, DEPTH * 1.04]),
  }));
  const flow = live.flow
    ? [
        {
          center: /** @type {Vec3} */ ([0, span / 2, 0]),
          size: /** @type {Vec3} */ ([0.6, span, 0.6]),
          brightness: live.flow,
        },
      ]
    : [];
  return { tokens, ring, pulses, flow };
}
