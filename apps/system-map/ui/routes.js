// The way each line takes across the deck, in floor units: through the channels between cells, so
// it covers no icon or name, and off the lines that lead elsewhere, so each can be followed by eye.
import {
  bounded,
  D,
  distance,
  enters,
  hexagon,
  hull,
  LATTICE,
  middle,
  overlap,
  RISE,
  toSegment,
} from "./geometry.js";

/** How near a line may come to a cell it passes. */
const CLEAR = 5;
/** Lines nearer than this look like one line, and an end this near a line looks like its end. */
const APART = 16;
/** What a way costs beside its length. Crossing a thin line is cheaper than crossing a use. */
const COST = { bend: 40, member: 90, use: 170, near: 14, end: 240 };
const STEP = 10;
/** How far out of the channels a line may go around the outermost cells. */
const OUT = 24;
/** The most times each way is found again, once the others are there. */
const ROUNDS = 4;

/** How far back on the floor the side of a block hides it. */
export const hidden = (height) => (height * RISE) / 0.62;

/** Where a line may bend: where three channels meet, and between the outermost cells and the edge. */
const CORNERS = (() => {
  const found = new Map();
  const add = (point) => found.set(point.map((v) => Math.round(v)).join(), point);
  const channel = D / Math.sqrt(3);
  for (const [x, z] of LATTICE) {
    for (const point of hexagon(x, z, channel)) add(point);
    for (const point of hexagon(x, z, channel + OUT))
      if (LATTICE.every((cell) => distance(point, cell) > channel)) add(point);
  }
  return [...found.values()];
})();

/** What a line must go around: each cell with its side, the Mac with what it holds. */
function obstacles(nodes) {
  return nodes
    .filter((n) => n.kind !== "outside")
    .map((n) => {
      const base = hexagon(n.x, n.z, n.radius + (n.kind === "cell" ? CLEAR : 2));
      const up = n.kind === "mac" ? 150 : hidden(n.height);
      return { id: n.id, polygon: hull([...base, ...base.map(([x, z]) => [x, z + up])]) };
    });
}

function crosses(a, b, [c, d]) {
  const side = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

const segments = (line) => line.slice(1).map((point, i) => [line[i], point]);

/** Whether one corner sees another past every cell. Worked out once for all the lines. */
function sights(around) {
  const known = new Map();
  return (i, j) => {
    const key = Math.min(i, j) * CORNERS.length + Math.max(i, j);
    if (!known.has(key))
      known.set(key, !around.some((o) => enters(CORNERS[i], CORNERS[j], o.polygon)));
    return known.get(key);
  };
}

/** The cheapest way for a line, with regard to the other lines as they are drawn. */
function findWay({ from, to, target }, { around, sees, members }, drawn) {
  // A line leaves one cell and enters another. Every other cell is in its way.
  const blocks = around.filter((o) => o.id !== from.id && o.id !== to.id);
  const others = drawn.filter((line) => line.target !== target);
  const parts = others.flatMap((line) => segments(line.points)).map((part) => bounded(part, APART));
  // Where each of the others starts, and where it points. At a gate it goes on.
  const ends = others.flatMap(({ points, leaves }) =>
    leaves ? [points[0]] : [points[0], points.at(-1)],
  );
  // Under a cell the line leaves or enters, nothing of it is seen.
  const seen = (point) =>
    [from, to].every((n) => !n.radius || distance(point, [n.x, n.z]) > n.radius + 6);

  function extra(a, b) {
    let sum = members.filter((m) => crosses(a, b, m)).length * COST.member;
    const here = bounded([a, b]);
    const near = parts.filter((part) => overlap(part, here)).map((part) => part.points);
    if (!near.length) return sum;
    sum += near.filter((part) => crosses(a, b, part)).length * COST.use;
    sum += ends.filter((end) => toSegment(end, a, b) < APART && seen(end)).length * COST.end;
    const count = Math.max(1, Math.round(distance(a, b) / STEP));
    for (let i = 0; i <= count; i++) {
      const point = middle(a, b, i / count);
      if (near.some((part) => toSegment(point, ...part) < APART) && seen(point)) sum += COST.near;
    }
    return sum;
  }

  const points = [[from.x, from.z], ...CORNERS, [to.x, to.z]];
  const end = points.length - 1;
  const clear = (i, j) =>
    i === 0 || j === end
      ? !blocks.some((o) => enters(points[i], points[j], o.polygon))
      : sees(i - 1, j - 1);
  const cost = points.map(() => Number.POSITIVE_INFINITY);
  const before = points.map(() => -1);
  const left = new Set(points.keys());
  cost[0] = 0;
  while (left.size) {
    let at = -1;
    for (const i of left) if (at < 0 || cost[i] < cost[at]) at = i;
    left.delete(at);
    if (at === end || cost[at] === Number.POSITIVE_INFINITY) break;
    for (const i of left) {
      const bends = i === end ? 0 : COST.bend;
      const next = cost[at] + distance(points[at], points[i]) + bends;
      if (next >= cost[i] || !clear(at, i)) continue;
      const all = next + extra(points[at], points[i]);
      if (all >= cost[i]) continue;
      cost[i] = all;
      before[i] = at;
    }
  }
  const way = [];
  for (let i = end; i >= 0; i = before[i]) way.unshift(points[i]);
  return way.length > 1 ? way : [points[0], points[end]];
}

/**
 * A way for each line. The first time each is found with regard to those before it, and then again
 * with regard to all the others, until none changes.
 * @template {{from: object, to: object, target: string, leaves: boolean,
 *   draw: (way: number[][]) => number[][]}} Line
 * @param {import("./layout.js").Placed[]} nodes @param {number[][][]} members
 * @param {Line[]} lines `draw` gives what shows of a way.
 * @returns {Map<Line, number[][]>}
 */
export function findWays(nodes, members, lines) {
  const around = obstacles(nodes);
  const board = { around, sees: sights(around), members };
  const drawn = new Map();
  for (let round = 0, changed = true; changed && round < ROUNDS; round++) {
    changed = false;
    for (const line of lines) {
      const others = [...drawn].filter(([it]) => it !== line).map(([, other]) => other);
      const points = line.draw(findWay(line, board, others));
      if (points.join() !== drawn.get(line)?.points.join()) changed = true;
      drawn.set(line, { target: line.target, leaves: line.leaves, points });
    }
  }
  return new Map([...drawn].map(([line, { points }]) => [line, points]));
}
