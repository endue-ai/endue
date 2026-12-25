/**
 * The way a thread of Eris's work takes (ADR 0760): a bow from her to the point of a window's
 * border that faces her, bent to the side, and as far, that keeps it off every other window, so
 * the whole thread shows over open desk. When no bow keeps clear, it goes round the windows in the
 * way: along the open desk between them, by their corners, its turns rounded (`routeOf`, ADR 0770),
 * so it stays one line to its end; a place shut in on every side is reached round the whole group
 * of windows (`thread-dive.ts`, ADR 0775), as the desk draws no thread over a window. The spark of
 * an errand to that window flies the same way (`errand-spark.ts`). Pure.
 */
import type { Box } from "./errand-targets";
import type { Point } from "./errand-thread";

/** How far, at most, a bow lifts off the straight way at its middle, per unit of bend. */
const LIFT = 70;
/** How far from another window the way keeps. */
export const CLEAR = 10;
/** The bends tried, in order: her usual gentle lift either way first, then wider ones. */
export const BENDS = [1, -1, 0.4, -0.4, 1.8, -1.8, 2.6, -2.6, 3.4, -3.4] as const;
/** The points a way is checked at. */
const CHECKS = 32;

/**
 * Where a thread bent `bend` from `from` to `to` is, `t` of the way (0 to 1): lifted off the
 * straight way at right angles, most at its middle; a positive bend lifts it up the screen.
 */
export function bow(from: Point, to: Point, t: number, bend = 1): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  // The normal that points up the screen (or left, for a level way going down): `bend` 1 lifts.
  let nx = dy / length;
  let ny = -dx / length;
  if (ny > 0 || (ny === 0 && nx > 0)) [nx, ny] = [-nx, -ny];
  const lift = Math.sin(Math.PI * t) * Math.min(LIFT, length / 4) * bend;
  return { x: from.x + dx * t + nx * lift, y: from.y + dy * t + ny * lift };
}

const within = (p: Point, b: Box, grow: number) =>
  p.x > b.x - grow && p.x < b.x + b.w + grow && p.y > b.y - grow && p.y < b.y + b.h + grow;

const inside = (p: Point, b: Box) =>
  p.x > b.x - CLEAR && p.x < b.x + b.w + CLEAR && p.y > b.y - CLEAR && p.y < b.y + b.h + CLEAR;

/** How many of a way's checked points lie on or near one of `boxes`, or off `bounds` when given. */
function hits(from: Point, to: Point, bend: number, boxes: readonly Box[], bounds?: Box): number {
  let n = 0;
  // The ends are hers and the window's: only the way between them counts.
  for (let i = 2; i < CHECKS - 1; i++) {
    const p = bow(from, to, i / CHECKS, bend);
    if (boxes.some((b) => inside(p, b)) || (bounds && !within(p, bounds, 0))) n++;
  }
  return n;
}

/**
 * The bend of the way from `from` to `to` that crosses the fewest of `others` (and leaves `bounds`,
 * the screen, the least), the first that crosses none.
 */
export function bendOf(from: Point, to: Point, others: readonly Box[], bounds?: Box): number {
  let best: number = BENDS[0];
  let fewest = Number.POSITIVE_INFINITY;
  for (const bend of BENDS) {
    const n = hits(from, to, bend, others, bounds);
    if (n === 0) return bend;
    if (n < fewest) [best, fewest] = [bend, n];
  }
  return best;
}

/** The way's length, measured on `steps` straight pieces. */
export function lengthOf(from: Point, to: Point, bend: number, steps = 48): number {
  let total = 0;
  let last = from;
  for (let i = 1; i <= steps; i++) {
    const p = bow(from, to, i / steps, bend);
    total += Math.hypot(p.x - last.x, p.y - last.y);
    last = p;
  }
  return total;
}

/** A way from her to an end: a bow bent `bend`, or, when `via` names turns, round them. */
export interface Route {
  from: Point;
  to: Point;
  bend: number;
  /** The turns of a way round windows, in order; none for a bow. */
  via?: readonly Point[];
}

/** How far outside a window's corner a way round it turns. */
export const ROUND = CLEAR + 8;
/** How round a turn is: the most of each side of it the curve takes. */
const TURN = 28;
/** How finely a way round windows is measured, per straight piece and per turn. */
const PIECE = 12;

/** Whether the straight piece from `a` to `b` passes through `box` grown by `grow` (Liang-Barsky). */
export function crosses(a: Point, b: Point, box: Box, grow = CLEAR): boolean {
  const x0 = box.x - grow;
  const x1 = box.x + box.w + grow;
  const y0 = box.y - grow;
  const y1 = box.y + box.h + grow;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let lo = 0;
  let hi = 1;
  for (const [p, q] of [
    [-dx, a.x - x0],
    [dx, x1 - a.x],
    [-dy, a.y - y0],
    [dy, y1 - a.y],
  ] as const) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) lo = Math.max(lo, r);
    else hi = Math.min(hi, r);
    if (lo > hi) return false;
  }
  // Touching it at one point only, at an end, is not going through it.
  return hi - lo > 1e-6;
}

/**
 * The turns of the shortest way from `from` to `to` round `others`, by their corners and over
 * open desk (inside `bounds`, when given); undefined when they shut the way in. A window either
 * end lies in or beside does not count: the way starts and ends there.
 */
export function turnsRound(
  from: Point,
  to: Point,
  others: readonly Box[],
  bounds?: Box,
): Point[] | undefined {
  const walls = others.filter((b) => !within(from, b, CLEAR) && !within(to, b, CLEAR));
  const corners = walls.flatMap((b) => [
    { x: b.x - ROUND, y: b.y - ROUND },
    { x: b.x + b.w + ROUND, y: b.y - ROUND },
    { x: b.x - ROUND, y: b.y + b.h + ROUND },
    { x: b.x + b.w + ROUND, y: b.y + b.h + ROUND },
  ]);
  const open = corners.filter(
    (p) => !walls.some((b) => within(p, b, CLEAR)) && (!bounds || within(p, bounds, 0)),
  );
  const nodes = [from, ...open, to];
  const clear = (a: Point, b: Point) => !walls.some((w) => crosses(a, b, w));
  // Dijkstra over the few corners: from is node 0, to the last.
  const far = nodes.map(() => Number.POSITIVE_INFINITY);
  const back = nodes.map(() => -1);
  const done = nodes.map(() => false);
  far[0] = 0;
  for (;;) {
    let at = -1;
    for (let i = 0; i < nodes.length; i++) {
      const d = far[i] as number;
      if (!done[i] && d !== Number.POSITIVE_INFINITY && (at < 0 || d < (far[at] as number))) at = i;
    }
    if (at < 0) return undefined;
    if (at === nodes.length - 1) break;
    done[at] = true;
    const a = nodes[at] as Point;
    for (let i = 1; i < nodes.length; i++) {
      if (done[i]) continue;
      const b = nodes[i] as Point;
      const d = (far[at] as number) + Math.hypot(b.x - a.x, b.y - a.y);
      if (d < (far[i] as number) && clear(a, b)) [far[i], back[i]] = [d, at];
    }
  }
  const turns: Point[] = [];
  for (let i = back[nodes.length - 1] as number; i > 0; i = back[i] as number) {
    turns.unshift(nodes[i] as Point);
  }
  return turns;
}

/**
 * The way from `from` to `to` that keeps off `others`: the first bow that does, else the way round
 * them by their corners, else the bow that crosses the fewest.
 */
export function routeOf(
  from: Point,
  to: Point,
  others: readonly Box[],
  bounds?: Box,
): { bend: number; via?: Point[] } {
  const bend = bendOf(from, to, others, bounds);
  if (hits(from, to, bend, others, bounds) === 0) return { bend };
  const via = turnsRound(from, to, others, bounds);
  // No turn needed: the straight way keeps clear where no bow does.
  if (via) return via.length ? { bend: 0, via } : { bend: 0 };
  return { bend };
}

/** A way round turns as points close together, and how far along it each lies. */
interface Laid {
  points: Point[];
  at: number[];
}

const laid = new WeakMap<readonly Point[], Map<string, Laid>>();

/** The points of `route`'s way round its turns: straight between them, each turn a soft curve. */
function layRound(route: Route & { via: readonly Point[] }): Laid {
  const key = `${route.from.x},${route.from.y},${route.to.x},${route.to.y}`;
  const byEnds = laid.get(route.via) ?? new Map<string, Laid>();
  laid.set(route.via, byEnds);
  const kept = byEnds.get(key);
  if (kept) return kept;
  const corners = [route.from, ...route.via, route.to];
  const points: Point[] = [route.from];
  for (let i = 1; i < corners.length - 1; i++) {
    const a = corners[i - 1] as Point;
    const c = corners[i] as Point;
    const b = corners[i + 1] as Point;
    const inLen = Math.hypot(c.x - a.x, c.y - a.y) || 1;
    const outLen = Math.hypot(b.x - c.x, b.y - c.y) || 1;
    const r = Math.min(TURN, inLen / 2, outLen / 2);
    const p0 = { x: c.x - ((c.x - a.x) / inLen) * r, y: c.y - ((c.y - a.y) / inLen) * r };
    const p2 = { x: c.x + ((b.x - c.x) / outLen) * r, y: c.y + ((b.y - c.y) / outLen) * r };
    points.push(p0);
    for (let k = 1; k < PIECE; k++) {
      const t = k / PIECE;
      const u = 1 - t;
      points.push({
        x: u * u * p0.x + 2 * u * t * c.x + t * t * p2.x,
        y: u * u * p0.y + 2 * u * t * c.y + t * t * p2.y,
      });
    }
    points.push(p2);
  }
  points.push(route.to);
  const at = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    at.push((at[i - 1] as number) + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const out = { points, at };
  if (byEnds.size > 8) byEnds.clear();
  byEnds.set(key, out);
  return out;
}

const hasTurns = (route: Route): route is Route & { via: readonly Point[] } =>
  (route.via?.length ?? 0) > 0;

/** Where `route` is, `t` of the way along it (0 to 1). */
export function pointOn(route: Route, t: number): Point {
  if (!hasTurns(route)) return bow(route.from, route.to, t, route.bend);
  const { points, at } = layRound(route);
  const total = at[at.length - 1] as number;
  const want = Math.min(1, Math.max(0, t)) * total;
  let lo = 0;
  let hi = at.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((at[mid] as number) <= want) lo = mid;
    else hi = mid;
  }
  const a = points[lo] as Point;
  const b = points[hi] as Point;
  const span = (at[hi] as number) - (at[lo] as number) || 1;
  const k = (want - (at[lo] as number)) / span;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

/** How long `route` is. */
export function routeLength(route: Route): number {
  if (!hasTurns(route)) return lengthOf(route.from, route.to, route.bend);
  const { at } = layRound(route);
  return at[at.length - 1] as number;
}
