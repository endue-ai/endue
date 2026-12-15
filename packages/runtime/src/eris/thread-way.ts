/**
 * The way a thread of Eris's work takes (ADR 0760): a bow from her to the point of a window's
 * border that faces her, bent to the side, and as far, that keeps it off every other window, so
 * the whole thread shows over open desk; a window over the way can still cut it, as the desk draws
 * no thread over a window. The spark of an errand to that window flies the same bow
 * (`errand-spark.ts`). Pure.
 */
import type { Box } from "./errand-targets";
import type { Point } from "./errand-thread";

/** How far, at most, a bow lifts off the straight way at its middle, per unit of bend. */
const LIFT = 70;
/** How far from another window the way keeps. */
const CLEAR = 10;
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

const inside = (p: Point, b: Box) =>
  p.x > b.x - CLEAR && p.x < b.x + b.w + CLEAR && p.y > b.y - CLEAR && p.y < b.y + b.h + CLEAR;

/** How many of a way's checked points lie on or near one of `boxes`. */
function hits(from: Point, to: Point, bend: number, boxes: readonly Box[]): number {
  let n = 0;
  // The ends are hers and the window's: only the way between them counts.
  for (let i = 2; i < CHECKS - 1; i++) {
    const p = bow(from, to, i / CHECKS, bend);
    if (boxes.some((b) => inside(p, b))) n++;
  }
  return n;
}

/** The bend of the way from `from` to `to` that crosses the fewest of `others`, the first that crosses none. */
export function bendOf(from: Point, to: Point, others: readonly Box[]): number {
  let best: number = BENDS[0];
  let fewest = Number.POSITIVE_INFINITY;
  for (const bend of BENDS) {
    const n = hits(from, to, bend, others);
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
