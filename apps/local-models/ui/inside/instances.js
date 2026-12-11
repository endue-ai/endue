// A layout as the GPU draws it: for each kind of thing, one list of instances (a box's centre, size
// and colour, ten numbers each), so a frame is one instanced draw per kind however many blocks the
// model has. Parts nobody stated, and the part in focus, are drawn as outlines.

/**
 * @typedef {import("./layout.js").Layout} Layout
 * @typedef {import("./layout.js").Box} Box
 * @typedef {[number, number, number]} Rgb
 * @typedef {{ chart(n: number): Rgb, text: Rgb, muted: Rgb, border: Rgb }} Palette Colours 0 to 1.
 * @typedef {typeof KINDS[number]} Kind
 */

/** Every kind drawn, in drawing order; `outline` is drawn as lines, the rest as solid boxes. */
export const KINDS = /** @type {const} */ ([
  "tokens",
  "embedding",
  "attention",
  "ffn",
  "norm",
  "output",
  "other",
  "ring",
  "pulse",
  "flow",
  "outline",
]);
export const FLOATS = 10;

/** @param {number[]} into @param {import("./layout.js").Vec3} c @param {import("./layout.js").Vec3} s @param {Rgb} rgb @param {number} a */
const push = (into, c, s, rgb, a) =>
  into.push(c[0], c[1], c[2], s[0], s[1], s[2], rgb[0], rgb[1], rgb[2], a);

/** @returns {Record<string, number[]>} */
const empty = () => Object.fromEntries(KINDS.map((k) => [k, []]));

/** @param {Record<string, number[]>} lists */
const typed = (lists) =>
  /** @type {Record<Kind, Float32Array>} */ (
    Object.fromEntries(
      Object.entries(lists)
        .filter(([, l]) => l.length)
        .map(([k, l]) => [k, new Float32Array(l)]),
    )
  );

/**
 * The parts' instances, which change only with the theme or the part in focus.
 * @param {Layout} layout @param {Palette} palette @param {string | undefined} lit
 * @returns {Partial<Record<Kind, Float32Array>>}
 */
export function partInstances(layout, palette, lit) {
  const lists = empty();
  const { outline } = lists;
  const colorOf = (/** @type {Box} */ b) =>
    b.part.color ? palette.chart(b.part.color) : palette.muted;
  for (const b of layout.boxes) {
    const { part } = b;
    if (!part.stated) push(outline, b.center, b.size, palette.muted, 1);
    else if (part.kind !== "attention" || !part.heads)
      push(lists[part.kind], b.center, b.size, colorOf(b), 1);
    if (part.id === lit) {
      const size = /** @type {import("./layout.js").Vec3} */ (b.size.map((s) => s + 0.25));
      push(outline, b.center, size, palette.text, 1);
    }
  }
  for (const c of layout.cells)
    if (c.part.stated) push(lists.attention, c.center, c.size, colorOf(c), 1);
  return typed(lists);
}

/**
 * The instances that move: the prompt's tokens, the ring, the pulses and the flow.
 * @param {ReturnType<typeof import("./layout.js").liveBoxes>} live @param {Palette} palette
 * @returns {Partial<Record<Kind, Float32Array>>}
 */
export function liveInstances(live, palette) {
  const lists = empty();
  for (const t of live.tokens) push(lists.tokens, t.center, t.size, palette.text, 0.8);
  for (const r of live.ring)
    push(lists.ring, r.center, r.size, r.lit ? palette.text : palette.border, 1);
  for (const p of live.pulses) push(lists.pulse, p.center, p.size, palette.text, 0.55);
  for (const f of live.flow)
    push(lists.flow, f.center, f.size, palette.text, 0.15 + 0.7 * f.brightness);
  return typed(lists);
}
