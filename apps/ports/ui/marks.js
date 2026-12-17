// The shape of each owner kind, on the radar and beside the owner's name everywhere else. Its colour
// is the page's `--port-<kind>`.

/** A regular shape's corners around 0, 0: `turn` is where the first one is, in corners from the right. */
const regular = (/** @type {number} */ corners, /** @type {number} */ radius, turn = 0) =>
  Array.from({ length: corners }, (_, at) => {
    const angle = ((at + turn) * 2 * Math.PI) / corners;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });

/** The corners of each kind's shape, for a mark of radius 1; a kind without any is a circle. */
/** @type {Record<string, number[][]>} */
export const SHAPES = {
  run: regular(4, 1.2),
  agent: regular(3, 1.25, -0.75),
  terminal: regular(4, 1.2, 0.5),
  container: regular(6, 1.08),
  app: [],
  shell: regular(3, 1.25, 0.75),
  system: [
    ...[
      [-0.4, -1.1],
      [0.4, -1.1],
      [0.4, -0.4],
      [1.1, -0.4],
      [1.1, 0.4],
      [0.4, 0.4],
    ],
    ...[
      [0.4, 1.1],
      [-0.4, 1.1],
      [-0.4, 0.4],
      [-1.1, 0.4],
      [-1.1, -0.4],
      [-0.4, -0.4],
    ],
  ],
  unknown: [],
};

/** Kinds drawn as an outline alone. */
export const HOLLOW = new Set(["unknown"]);

const SVG = "http://www.w3.org/2000/svg";

/** A kind's mark as a picture, with the ring of what was left behind. @param {Document} doc @param {string} kind */
export function markOf(doc, kind, left = false) {
  const make = (
    /** @type {string} */ tag,
    /** @type {Record<string, string | number>} */ attrs,
  ) => {
    const el = doc.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
    return el;
  };
  const corners = SHAPES[kind] ?? [];
  const size = left ? 4 : 5;
  const points = corners.map((at) => at.map((n) => (n * size).toFixed(1)).join()).join(" ");
  const shape = points ? make("polygon", { points }) : make("circle", { r: size });
  // icon: own: an owner kind's mark, the radar's legend.
  const svg = make("svg", { class: "mark", viewBox: "-8 -8 16 16", "aria-hidden": "true" });
  svg.dataset.kind = kind;
  svg.append(shape);
  if (left) svg.append(make("circle", { class: "left", r: 7 }));
  return svg;
}
