/**
 * A thread on a crowded desk (ADR 0775): it ends where its window's frame shows, goes round groups
 * of touching windows when no gap lets it through, and marks where it goes under a window and comes
 * out again.
 */
import { describe, expect, it } from "vitest";
import { type Box, borderPoint } from "./errand-targets";
import type { Point } from "./errand-thread";
import { clustersOf, divesOf, openBorder, routeRound } from "./thread-dive";
import { pointOn, type Route, routeLength } from "./thread-way";

const inside = (p: Point, b: Box) => p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h;
const onFrame = (p: Point, b: Box) =>
  (Math.abs(p.x - b.x) < 0.5 || Math.abs(p.x - b.x - b.w) < 0.5
    ? p.y >= b.y && p.y <= b.y + b.h
    : false) ||
  (Math.abs(p.y - b.y) < 0.5 || Math.abs(p.y - b.y - b.h) < 0.5
    ? p.x >= b.x && p.x <= b.x + b.w
    : false);

/** The points of `route` from `skip` px on, every 4 px. */
function samples(route: Route, skip = 30): Point[] {
  const length = routeLength(route);
  const out: Point[] = [];
  for (let d = skip; d < length - 2; d += 4) out.push(pointOn(route, d / length));
  return out;
}

const screen: Box = { x: 0, y: 0, w: 1100, h: 1000 };
/** Two rows of windows that touch and overlap, from x 80 to 1090: no gap a way can take. */
const wall: Box[] = [
  { x: 80, y: 380, w: 260, h: 200 },
  { x: 330, y: 370, w: 260, h: 210 },
  { x: 580, y: 380, w: 260, h: 200 },
  { x: 830, y: 390, w: 260, h: 190 },
  { x: 200, y: 570, w: 260, h: 200 },
  { x: 450, y: 580, w: 260, h: 200 },
  { x: 700, y: 575, w: 260, h: 200 },
];

describe("a thread on a crowded desk (ADR 0775)", () => {
  it("touching windows are one group; one standing apart is its own", () => {
    const apart: Box = { x: 20, y: 20, w: 40, h: 40 };
    const groups = clustersOf([...wall, apart]);
    expect(groups).toHaveLength(2);
    expect(groups).toContainEqual({ x: 80, y: 370, w: 1010, h: 410 });
    expect(groups).toContainEqual(apart);
  });

  it("goes round the whole group when no gap lets it through, and shows to its end", () => {
    const eris = { x: 900, y: 150 };
    const target: Box = { x: 0, y: 860, w: 220, h: 140 };
    const to = openBorder(target, eris, []);
    const route = { from: eris, to, ...routeRound(eris, to, wall, screen) };
    expect(route.via?.length).toBeGreaterThan(0);
    for (const p of samples(route)) {
      expect(
        wall.some((b) => inside(p, b)),
        `${p.x.toFixed(0)},${p.y.toFixed(0)}`,
      ).toBe(false);
    }
    expect(divesOf(route, wall, 30)).toEqual([]);
  });

  it("ends on the part of its window's frame that no window in front covers", () => {
    const eris = { x: 900, y: 100 };
    const target: Box = { x: 100, y: 500, w: 400, h: 300 };
    // A window in front covers the target's top right, the side facing her.
    const front: Box = { x: 300, y: 450, w: 400, h: 200 };
    const to = openBorder(target, eris, [front]);
    expect(onFrame(to, target)).toBe(true);
    expect(inside(to, { x: front.x - 10, y: front.y - 10, w: front.w + 20, h: front.h + 20 })).toBe(
      false,
    );
    // The nearest part that shows: down the right edge, below the window in front.
    expect(to.x).toBe(target.x + target.w);
    expect(to.y).toBeGreaterThan(front.y + front.h + 10);
    // A frame covered whole keeps the point facing her.
    const all: Box = { x: 50, y: 450, w: 500, h: 400 };
    expect(openBorder(target, eris, [all])).toEqual(borderPoint(target, eris));
  });

  it("into a group only at the door nearest its end, marked where it goes under", () => {
    const eris = { x: 900, y: 100 };
    // Its end lies inside the group: covered by windows round it.
    const to = { x: 460, y: 575 };
    const route = { from: eris, to, ...routeRound(eris, to, wall, screen) };
    const via = route.via ?? [];
    const door = via[via.length - 1] as Point;
    // The door is just outside the group, at its top.
    expect(door.y).toBeLessThan(370);
    expect(Math.abs(door.x - 460)).toBeLessThan(1);
    const dives = divesOf(route, wall, 30);
    expect(dives).toHaveLength(1);
    // The mark is on the open side, just short of the window.
    const mark = pointOn(route, dives[0] as number);
    expect(wall.some((b) => inside(mark, b))).toBe(false);
    expect(mark.y).toBeGreaterThan(340);
  });

  it("a way under one window is marked where it goes under and where it comes out", () => {
    const window: Box = { x: 200, y: -50, w: 100, h: 200 };
    const route: Route = { from: { x: 0, y: 50 }, to: { x: 500, y: 50 }, bend: 0 };
    const dives = divesOf(route, [window]);
    expect(dives).toHaveLength(2);
    const [under, out] = dives.map((t) => pointOn(route, t));
    expect(under?.x).toBeLessThan(200);
    expect(under?.x).toBeGreaterThan(190);
    expect(out?.x).toBeGreaterThan(300);
    expect(out?.x).toBeLessThan(310);
    expect(divesOf(route, [])).toEqual([]);
  });
});
