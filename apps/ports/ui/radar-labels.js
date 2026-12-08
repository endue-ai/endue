// Where each mark's port number goes: beside the mark, on the first side where it covers nothing. A
// crowded radar has none.

/** The most marks that get a number, and a digit's size at the theme's smallest text. */
const MOST = 60;
const DIGIT = 6.5;
const HIGH = 14;

/** The room a mark's line takes around it: what was left behind, or the one that is selected. */
const RING = 6;

/** @typedef {{ x: number, y: number, w: number, h: number }} Box from its middle, half its size */

const apart = (/** @type {Box} */ a, /** @type {Box} */ b) =>
  Math.abs(a.x - b.x) >= a.w + b.w || Math.abs(a.y - b.y) >= a.h + b.h;

/**
 * How far from each mark's middle its number's is, by the mark's id.
 * @param {Array<{ id: string, x: number, y: number, size: number, row: { port: number, left?: unknown } }>} marks
 * @param {Box[]} taken what is drawn there already
 * @param {number} width the field's
 * @returns {Map<string, { x: number, y: number }>}
 */
export function labelsOf(marks, taken, width) {
  const labels = new Map();
  if (marks.length > MOST) return labels;
  const boxes = [
    ...taken,
    ...marks.map(({ x, y, size, row }) => {
      const reach = size + (row.left ? RING : 0);
      return { x, y, w: reach, h: reach };
    }),
  ];
  for (const [at, mark] of marks.entries()) {
    const own = taken.length + at;
    const [w, h] = [(String(mark.row.port).length * DIGIT) / 2 + 1, HIGH / 2];
    const [side, over] = [mark.size + RING + w + 2, mark.size + RING + h];
    const sides = [
      { x: side, y: 0 },
      { x: -side, y: 0 },
      { x: 0, y: over },
      { x: 0, y: -over },
    ];
    const found = sides.find((by) => {
      const box = { x: mark.x + by.x, y: mark.y + by.y, w, h };
      if (box.x - w < 0 || box.x + w > width) return false;
      return boxes.every((other, index) => index === own || apart(box, other));
    });
    if (!found) continue;
    labels.set(mark.id, found);
    boxes.push({ x: mark.x + found.x, y: mark.y + found.y, w, h });
  }
  return labels;
}
