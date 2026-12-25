// Walking the radar by keyboard: up and down go out and in along a sector's marks, left and right to
// the sectors beside it, Home and End to the youngest and the oldest of one.

/** @typedef {import("./radar.js").Mark} Mark */

/** A sector's marks from the centre out. */
const outward = (/** @type {Mark[]} */ marks, /** @type {number} */ sector) =>
  marks
    .filter((mark) => mark.sector === sector)
    .sort((a, b) => a.distance - b.distance || a.angle - b.angle);

/**
 * The mark a key leads to from the one called `id`; from none, the innermost of the first sector.
 * @param {Pick<import("./radar.js").Layout, "sectors" | "marks">} layout
 * @param {string | null | undefined} id
 * @param {string} key
 * @returns {string | undefined}
 */
export function step({ sectors, marks }, id, key) {
  const here = marks.find((mark) => mark.id === id);
  if (!here) return outward(marks, 0)[0]?.id;
  const line = outward(marks, here.sector);
  const at = line.indexOf(here);
  if (key === "ArrowUp") return (line[at + 1] ?? here).id;
  if (key === "ArrowDown") return (line[at - 1] ?? here).id;
  if (key === "Home") return line[0]?.id;
  if (key === "End") return line.at(-1)?.id;
  const beside = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
  if (beside === 0 || sectors.length < 2) return here.id;
  const next = (here.sector + beside + sectors.length) % sectors.length;
  const away = (/** @type {Mark} */ mark) => Math.abs(mark.distance - here.distance);
  return outward(marks, next).reduce((a, b) => (away(b) < away(a) ? b : a)).id;
}
