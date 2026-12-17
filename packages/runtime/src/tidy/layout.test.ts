import { describe, expect, it } from "vitest";
import { inSight, shared, sight, tidied, viewArea } from "./layout";

const AREA = { x: 76, y: 72, w: 1288, h: 716 };

/** No two of `rects` overlap, and each lies in `area`. */
const tidy = (rects: { x: number; y: number; w: number; h: number }[], area = AREA) =>
  rects.every((a, i) => rects.every((b, j) => i === j || shared(a, b) === 0)) &&
  rects.every(
    (r) =>
      r.x >= area.x &&
      r.y >= area.y &&
      r.x + r.w <= area.x + area.w + 1 &&
      r.y + r.h <= area.y + area.h + 1,
  );

describe("where tidied windows go", () => {
  it("gives one window the whole area", () => {
    expect(tidied(1, AREA)).toEqual([AREA]);
  });

  it("lays two side by side, the window in use the larger", () => {
    const [lead, other] = tidied(2, AREA);
    expect(lead).toEqual({ x: 76, y: 72, w: 766, h: 716 });
    expect(other).toEqual({ x: 854, y: 72, w: 510, h: 716 });
  });

  it("stacks up to three others at the right of the window in use", () => {
    const four = tidied(4, AREA);
    expect(four[0]).toEqual({ x: 76, y: 72, w: 766, h: 716 });
    expect(four.slice(1).map((r) => r.x)).toEqual([854, 854, 854]);
    expect(new Set(four.slice(1).map((r) => r.h)).size).toBe(1);
    expect(tidy(four)).toBe(true);
  });

  it("gives the window in use half beside a grid of up to six", () => {
    const seven = tidied(7, AREA);
    expect(seven[0]?.w).toBe(638);
    expect(new Set(seven.slice(1).map((r) => r.x)).size).toBe(2);
    expect(tidy(seven)).toBe(true);
  });

  it("gives more than seven equal cells that stay in the area", () => {
    for (const n of [8, 9, 12, 17]) {
      const rects = tidied(n, AREA);
      expect(rects).toHaveLength(n);
      expect(tidy(rects)).toBe(true);
    }
  });

  it("has no window for none", () => {
    expect(tidied(0, AREA)).toEqual([]);
  });
});

describe("the view", () => {
  it("is the free area of the app on the canvas, wherever the person panned and zoomed", () => {
    expect(viewArea({ w: 1440, h: 900 }, { x: 0, y: 0 })).toEqual(AREA);
    expect(viewArea({ w: 1440, h: 900 }, { x: -1600, y: 40 })).toEqual({ ...AREA, x: 1676, y: 32 });
    expect(viewArea({ w: 1440, h: 900 }, { x: 0, y: 0 }, 0.5)).toEqual({
      x: 152,
      y: 144,
      w: 2576,
      h: 1432,
    });
  });

  it("sees a window a third of which is on screen, and not one that only peeks in", () => {
    const view = sight({ w: 1440, h: 900 }, { x: 0, y: 0 });
    expect(inSight({ x: 200, y: 200, w: 400, h: 300 }, view)).toBe(true);
    expect(inSight({ x: 1300, y: 200, w: 400, h: 300 }, view)).toBe(true);
    expect(inSight({ x: 1340, y: 200, w: 400, h: 300 }, view)).toBe(false);
    expect(inSight({ x: 1700, y: 200, w: 400, h: 300 }, view)).toBe(false);
  });
});
