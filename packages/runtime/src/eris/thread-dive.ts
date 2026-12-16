/**
 * A thread on a crowded desk (ADR 0775). The desk's page lies under every window, so a thread
 * that crosses a window is hidden there: on a desk whose windows touch, the bow and the way round
 * them by their gaps (`thread-way.ts`) can find no open way, and a thread showed only its last
 * piece. Here: a thread ends on a part of its window's frame no window in front covers
 * (`openBorder`); when no gap lets it through, it goes round each group of touching windows as one
 * (`clustersOf`), along their outside, into the group only at the door nearest what it ends on;
 * and where it still runs under a window, the points where it goes under and comes out are marked
 * (`divesOf`), so its pieces read as one line. Pure.
 */
import { type Box, borderPoint } from "./errand-targets";
import type { Point } from "./errand-thread";
import { CLEAR, pointOn, ROUND, type Route, routeLength, routeOf, turnsRound } from "./thread-way";

/** How far apart the frame is looked at for a part no window covers. */
const BORDER_STEP = 16;
/** How finely a way is looked at for where it goes under a window. */
const DIVE_STEP = 4;
/** How far short of a window's edge a dive is marked, so the mark shows whole. */
const MARK_OFF = 5;

const within = (p: Point, b: Box, grow: number) =>
  p.x > b.x - grow && p.x < b.x + b.w + grow && p.y > b.y - grow && p.y < b.y + b.h + grow;

/** The point `d` along `box`'s frame, clockwise from its top left corner. */
function alongFrame(box: Box, d: number): Point {
  if (d < box.w) return { x: box.x + d, y: box.y };
  if (d < box.w + box.h) return { x: box.x + box.w, y: box.y + d - box.w };
  if (d < 2 * box.w + box.h) return { x: box.x + box.w - (d - box.w - box.h), y: box.y + box.h };
  return { x: box.x, y: box.y + box.h - (d - 2 * box.w - box.h) };
}

/**
 * Where a thread from `toward` meets `box`'s frame, clear of `above` (the windows in front of it):
 * the point that faces `toward` when it shows, else the showing point of the frame nearest
 * `toward`, else (the frame all covered) the one that faces it.
 */
export function openBorder(box: Box, toward: Point, above: readonly Box[]): Point {
  const facing = borderPoint(box, toward);
  const open = (p: Point) => !above.some((b) => within(p, b, CLEAR));
  if (open(facing)) return facing;
  const frame = 2 * (box.w + box.h);
  const n = Math.max(4, Math.ceil(frame / BORDER_STEP));
  let best: Point | undefined;
  let near = Number.POSITIVE_INFINITY;
  for (let i = 0; i < n; i++) {
    const p = alongFrame(box, (i * frame) / n);
    const d = Math.hypot(p.x - toward.x, p.y - toward.y);
    if (d < near && open(p)) [best, near] = [p, d];
  }
  return best ?? facing;
}

/** Whether `a` and `b`, each grown by `grow`, overlap. */
const meet = (a: Box, b: Box, grow: number) =>
  a.x - grow < b.x + b.w + grow &&
  b.x - grow < a.x + a.w + grow &&
  a.y - grow < b.y + b.h + grow &&
  b.y - grow < a.y + a.h + grow;

const union = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
};

/**
 * Windows that touch, or stand too close for a way between them, as one box each: the box round
 * each group. Groups whose boxes meet are one group.
 */
export function clustersOf(boxes: readonly Box[]): Box[] {
  const groups = boxes.map((b) => ({ ...b }));
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < groups.length && !merged; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        if (!meet(groups[i] as Box, groups[j] as Box, ROUND)) continue;
        groups[i] = union(groups[i] as Box, groups[j] as Box);
        groups.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  return groups;
}

/** The way into `group` nearest `p`, just outside it and inside `bounds`. */
function doorOf(group: Box, p: Point, bounds?: Box): Point | undefined {
  const x = Math.min(Math.max(p.x, group.x), group.x + group.w);
  const y = Math.min(Math.max(p.y, group.y), group.y + group.h);
  const doors = [
    { x: group.x - ROUND, y },
    { x: group.x + group.w + ROUND, y },
    { x, y: group.y - ROUND },
    { x, y: group.y + group.h + ROUND },
  ].filter((d) => !bounds || within(d, bounds, 0));
  let best: Point | undefined;
  let near = Number.POSITIVE_INFINITY;
  for (const d of doors) {
    const far = Math.hypot(d.x - p.x, d.y - p.y);
    if (far < near) [best, near] = [d, far];
  }
  return best;
}

/**
 * The way from `from` to `to` on a crowded desk: as `routeOf` finds it when it keeps off `others`,
 * else round the groups of touching windows, in and out of a group only at the door nearest an end
 * inside it; the bow that crosses the fewest when even that is shut.
 */
export function routeRound(
  from: Point,
  to: Point,
  others: readonly Box[],
  bounds?: Box,
): { bend: number; via?: Point[] } {
  // Worked out again only when an end or a window moved: the canvas asks every frame.
  const key = keyOf([from, to, bounds, ...others]);
  const kept = routes.get(key);
  if (kept) return kept;
  const made = findRound(from, to, others, bounds);
  remember(routes, key, made);
  return made;
}

/** The ways and dives worked out lately, by what they were worked out from. */
const routes = new Map<string, { bend: number; via?: Point[] }>();
const diving = new Map<string, number[]>();
const KEPT = 32;

const keyOf = (parts: readonly (Point | Box | undefined)[]) =>
  parts
    .map((p) =>
      p
        ? Object.values(p)
            .map((v) => Math.round(v))
            .join(",")
        : "-",
    )
    .join(";");

function remember<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.size >= KEPT) map.delete(map.keys().next().value as string);
  map.set(key, value);
}

function findRound(
  from: Point,
  to: Point,
  others: readonly Box[],
  bounds?: Box,
): { bend: number; via?: Point[] } {
  const found = routeOf(from, to, others, bounds);
  if (!hitsAny({ from, to, ...found }, others)) return found;
  const groups = clustersOf(others);
  const home = (p: Point) => groups.find((g) => within(p, g, CLEAR));
  const [fromIn, toIn] = [home(from), home(to)];
  // Both ends in one group: no way round it reaches either.
  if (fromIn && fromIn === toIn) return found;
  const exit = fromIn && doorOf(fromIn, from, bounds);
  const door = toIn && doorOf(toIn, to, bounds);
  if ((fromIn && !exit) || (toIn && !door)) return found;
  const turns = turnsRound(exit ?? from, door ?? to, groups, bounds);
  if (!turns) return found;
  return { bend: 0, via: [...(exit ? [exit] : []), ...turns, ...(door ? [door] : [])] };
}

/** Whether `route` passes under any of `boxes` between its ends. */
function hitsAny(route: Route, boxes: readonly Box[]): boolean {
  const steps = Math.max(8, Math.ceil(routeLength(route) / DIVE_STEP));
  for (let i = 1; i < steps; i++) {
    const p = pointOn(route, i / steps);
    if (boxes.some((b) => within(p, b, 0))) return true;
  }
  return false;
}

/**
 * Where `route` goes under one of `boxes` and comes out again, as shares of its length, each just
 * on the open side of the window's edge; none within `skip` of where it starts (her body).
 */
export function divesOf(route: Route, boxes: readonly Box[], skip = 0): number[] {
  if (!boxes.length) return [];
  const key = `${skip};${route.bend};${keyOf([route.from, route.to, ...(route.via ?? []), undefined, ...boxes])}`;
  const kept = diving.get(key);
  if (kept) return kept;
  const made = findDives(route, boxes, skip);
  remember(diving, key, made);
  return made;
}

function findDives(route: Route, boxes: readonly Box[], skip: number): number[] {
  const length = routeLength(route);
  if (length <= 0) return [];
  const steps = Math.max(8, Math.ceil(length / DIVE_STEP));
  const off = MARK_OFF / length;
  const dives: number[] = [];
  let under: boolean | undefined;
  let last = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (t * length < skip) continue;
    const p = pointOn(route, t);
    const now = boxes.some((b) => within(p, b, 0));
    if (under === false && now) dives.push(Math.max(0, last - off));
    if (under === true && !now) dives.push(Math.min(1, t + off));
    under = now;
    last = t;
  }
  return dives;
}
