// The way a thread of Eris's work takes (ADR 0760): a bow from her to a window's frame, bent the way
// that keeps it off every other window.
import { describe, expect, it } from "vitest";
import { BENDS, bendOf, bow, crosses, lengthOf, pointOn, routeLength, routeOf } from "./thread-way";

const her = { x: 700, y: 100 };

describe("the way of a thread", () => {
  it("starts at her, ends on the frame, and lifts up the screen at its middle", () => {
    const to = { x: 1100, y: 100 };
    const end = bow(her, to, 1);
    expect(bow(her, to, 0)).toEqual(her);
    expect([end.x, end.y].map(Math.round)).toEqual([to.x, to.y]);
    const middle = bow(her, to, 0.5);
    expect(middle.x).toBeCloseTo(900);
    expect(middle.y).toBeCloseTo(30);
    // The same way back lifts the same side: a spark home flies the thread it went out on.
    expect(bow(to, her, 0.5).y).toBeCloseTo(30);
    // Straight down, it bows to the left for a positive bend, to the right for a negative one.
    const below = { x: 700, y: 500 };
    expect(bow(her, below, 0.5).x).toBeLessThan(700);
    expect(bow(her, below, 0.5, -1).x).toBeGreaterThan(700);
  });

  it("takes her usual lift when nothing is in the way", () => {
    expect(bendOf(her, { x: 1100, y: 400 }, [])).toBe(BENDS[0]);
  });

  it("bends the other way, or further, round a window that lies across it", () => {
    const to = { x: 1100, y: 100 };
    // A window just above the straight way: her usual lift would run through it.
    const over = { x: 820, y: 20, w: 160, h: 60 };
    const bend = bendOf(her, to, [over]);
    expect(bend).toBeLessThan(0);
    for (let i = 1; i < 32; i++) {
      const p = bow(her, to, i / 32, bend);
      const inside = p.x > over.x && p.x < over.x + over.w && p.y > over.y && p.y < over.y + over.h;
      expect(inside, `point ${i}`).toBe(false);
    }
  });

  it("with no way clear, takes the one that crosses the least", () => {
    const wall = { x: 850, y: -400, w: 100, h: 1000 };
    expect(BENDS).toContain(bendOf(her, { x: 1100, y: 100 }, [wall]));
  });

  it("measures about the straight length for a gentle bow", () => {
    const length = lengthOf(her, { x: 1100, y: 100 }, 0);
    expect(length).toBeCloseTo(400, 0);
    expect(lengthOf(her, { x: 1100, y: 100 }, 1)).toBeGreaterThan(length);
  });
});

describe("a way round windows (ADR 0769)", () => {
  const inside = (p: { x: number; y: number }, b: { x: number; y: number; w: number; h: number }) =>
    p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h;

  it("tells a straight piece that goes through a window from one that passes it", () => {
    const box = { x: 100, y: 100, w: 100, h: 100 };
    expect(crosses({ x: 0, y: 150 }, { x: 300, y: 150 }, box)).toBe(true);
    expect(crosses({ x: 0, y: 20 }, { x: 300, y: 20 }, box)).toBe(false);
  });

  it("keeps a bow when one is clear", () => {
    expect(routeOf(her, { x: 1100, y: 400 }, [])).toEqual({ bend: BENDS[0] });
  });

  it("goes round a wall no bow clears, one line from her to the end, over open desk only", () => {
    const to = { x: 1100, y: 100 };
    const wall = { x: 850, y: -100, w: 100, h: 600 };
    const route = routeOf(her, to, [wall], { x: 0, y: 0, w: 1400, h: 900 });
    expect(route.via?.length).toBeGreaterThan(0);
    const way = { from: her, to, ...route };
    expect(pointOn(way, 0)).toEqual(her);
    const end = pointOn(way, 1);
    expect([end.x, end.y].map(Math.round)).toEqual([to.x, to.y]);
    for (let i = 0; i <= 64; i++) {
      expect(inside(pointOn(way, i / 64), wall), `point ${i}`).toBe(false);
    }
    // It goes under the wall's foot, the only open way: longer than the straight one.
    expect(Math.max(...(route.via ?? []).map((p) => p.y))).toBeGreaterThan(wall.y + wall.h);
    expect(routeLength(way)).toBeGreaterThan(400);
  });

  it("finds its way through a gap between two windows", () => {
    const to = { x: 1100, y: 300 };
    const top = { x: 850, y: -200, w: 100, h: 440 };
    const bottom = { x: 850, y: 330, w: 100, h: 800 };
    const route = routeOf({ x: 600, y: 300 }, to, [top, bottom], { x: 0, y: 0, w: 1400, h: 900 });
    const way = { from: { x: 600, y: 300 }, to, ...route };
    for (let i = 0; i <= 64; i++) {
      const p = pointOn(way, i / 64);
      expect(inside(p, top) || inside(p, bottom), `point ${i}`).toBe(false);
    }
  });

  it("with the end shut in on every side, takes the bow that crosses the least", () => {
    const to = { x: 1100, y: 100 };
    const walls = [
      { x: 1000, y: -1000, w: 20, h: 3000 },
      { x: 1180, y: -1000, w: 20, h: 3000 },
      { x: 1020, y: -1000, w: 160, h: 1050 },
      { x: 1020, y: 150, w: 160, h: 1000 },
    ];
    const route = routeOf(her, to, walls, { x: 0, y: 0, w: 1400, h: 900 });
    expect(route.via).toBeUndefined();
    expect(BENDS).toContain(route.bend);
  });
});
