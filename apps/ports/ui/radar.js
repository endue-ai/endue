// Where everything on the radar stands: a pure function of the rows, the size and the time. A sector is
// a project, the distance from the centre is age, and a mark's size is its process's memory.
import { labelsOf } from "./radar-labels.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** How far from the centre an age is, of the radius; between two of them it is on a log scale. */
const AGES = [
  ...[
    { age: MINUTE, distance: 0.1 },
    { name: "hour", age: HOUR, distance: 0.34 },
  ],
  ...[
    { name: "day", age: DAY, distance: 0.6 },
    { name: "week", age: WEEK, distance: 0.82 },
  ],
  { age: 8 * WEEK, distance: 0.92 },
];
const OUTERMOST = 0.92;

/** Room around the field for the projects' names, and beside a sector's marks, in radians at most. */
const MARGIN = 18;
const APART = 0.12;

/** @typedef {import("./model.js").Row} Row */
/** @typedef {{ id: string, row: Row, sector: number, angle: number, distance: number, x: number,
 *   y: number, size: number, label?: { x: number, y: number } }} Mark `label` is where its number is,
 *   from its middle */
/** @typedef {{ project: string | null, from: number, to: number }} Sector */
/** @typedef {{ width: number, height: number, x: number, y: number, radius: number,
 *   rings: Array<{ age: string, distance: number }>, sectors: Sector[], marks: Mark[] }} Layout */

/** How far out a row stands: what has no start time stands with the oldest. */
function distanceOf(/** @type {number | null} */ age) {
  if (age === null) return OUTERMOST;
  const next = AGES.findIndex((one) => age < one.age);
  if (next === 0) return AGES[0]?.distance ?? 0;
  const [from, to] = [AGES[next - 1], AGES[next]];
  if (!from || !to) return OUTERMOST;
  const part = Math.log(age / from.age) / Math.log(to.age / from.age);
  return from.distance + part * (to.distance - from.distance);
}

/** A mark's radius in pixels, smaller on a small or a crowded field. */
function sizeOf(/** @type {number | null} */ memory, /** @type {number} */ scale) {
  const grown = 4 + 9 * Math.sqrt((memory ?? 0) / 2 ** 29);
  return Math.max(3, Math.min(13, grown) * scale);
}

/** The projects in a fixed order, by name with the rows of none last. */
const byName = (/** @type {Sector["project"]} */ a, /** @type {Sector["project"]} */ b) =>
  Number(a === null) - Number(b === null) || (a ?? "").localeCompare(b ?? "");

/**
 * @param {Row[]} rows
 * @param {{ width: number, height: number, now: number }} field
 * @returns {Layout}
 */
export function layout(rows, { width, height, now }) {
  const [x, y] = [width / 2, height / 2];
  const radius = Math.max(0, Math.min(x, y) - MARGIN);
  const scale =
    Math.min(1, Math.max(0.75, radius / 240)) *
    Math.min(1, Math.max(0.6, Math.sqrt(80 / rows.length)));
  /** @type {Map<string | null, Row[]>} */
  const projects = new Map();
  for (const row of rows) {
    const name = row.project?.name ?? null;
    projects.set(name, [...(projects.get(name) ?? []), row]);
  }
  const names = [...projects.keys()].sort(byName);
  // A project with more listeners gets more of the circle, but not so much that a small one has none.
  const weigh = (/** @type {string | null} */ name) =>
    1 + Math.sqrt(projects.get(name)?.length ?? 0);
  const all = names.reduce((sum, name) => sum + weigh(name), 0);
  /** @type {Sector[]} */
  const sectors = [];
  /** @type {Mark[]} */
  const marks = [];
  let from = -Math.PI / 2;
  for (const project of names) {
    const to = from + (2 * Math.PI * weigh(project)) / all;
    const own = [...(projects.get(project) ?? [])].sort(
      (a, b) => a.port - b.port || a.id.localeCompare(b.id),
    );
    const edge = Math.min(APART, (to - from) / 8);
    for (const [at, row] of own.entries()) {
      const angle = from + edge + ((to - from - 2 * edge) * (at + 0.5)) / own.length;
      const distance = distanceOf(row.since === null ? null : Math.max(0, now - row.since));
      marks.push({
        ...{ id: row.id, row, sector: sectors.length, angle, distance },
        x: x + Math.cos(angle) * distance * radius,
        y: y + Math.sin(angle) * distance * radius,
        size: sizeOf(row.memory, scale),
      });
    }
    sectors.push({ project, from, to });
    from = to;
  }
  const rings = AGES.flatMap(({ name, distance }) => (name ? [{ age: name, distance }] : []));
  // The rings' names stand at the top.
  const named = rings.map(({ distance }) => ({ x, y: y - distance * radius, w: 22, h: 8 }));
  const labels = labelsOf(marks, named, width);
  for (const mark of marks) mark.label = labels.get(mark.id);
  return { width, height, x, y, radius, rings, sectors, marks };
}

/**
 * The mark at a point, or the nearest one a finger's width around it.
 * @param {Array<Pick<Mark, "id" | "x" | "y" | "size">>} marks @param {number} x @param {number} y
 */
export function markAt(marks, x, y) {
  let found;
  let best = 8;
  for (const mark of marks) {
    const away = Math.hypot(mark.x - x, mark.y - y) - mark.size;
    if (away < best) [found, best] = [mark.id, away];
  }
  return found;
}
