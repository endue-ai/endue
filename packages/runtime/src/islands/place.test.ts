import { describe, expect, it } from "vitest";
import {
  BETWEEN,
  CARD,
  freeArea,
  freeSlot,
  GAP,
  inSight,
  layout,
  panFor,
  regionOf,
  seen,
  windowArea,
} from "./place";

const SCREEN = { w: 1440, h: 900 };

describe("an island's region", () => {
  it("is the free area of the app, one screen and a gap to the right of the person's view", () => {
    const base = freeArea(SCREEN, { x: 0, y: 0 });
    expect(base).toEqual({ x: 76, y: 72, w: 1288, h: 716 });
    expect(regionOf(1, base, SCREEN)).toEqual({ ...base, x: 76 + 1440 + BETWEEN, slot: 1 });
    expect(regionOf(2, base, SCREEN).x).toBe(76 + 2 * (1440 + BETWEEN));
  });

  it("lies beside the view the person had, wherever the canvas was panned", () => {
    const base = freeArea(SCREEN, { x: -300, y: 40 });
    expect(base).toMatchObject({ x: 376, y: 32 });
    // Panned so the region fills the free area: the person's pan, a screen and a gap further.
    expect(panFor(regionOf(1, base, SCREEN))).toEqual({ x: -300 - 1440 - BETWEEN, y: 40 });
  });

  it("takes the smallest place in the row no island holds", () => {
    const base = freeArea(SCREEN, { x: 0, y: 0 });
    expect(freeSlot([])).toBe(1);
    expect(freeSlot([regionOf(1, base, SCREEN), regionOf(3, base, SCREEN)])).toBe(2);
  });

  it("is in sight once more than half of it is on screen, at any zoom", () => {
    const place = regionOf(1, freeArea(SCREEN, { x: 0, y: 0 }), SCREEN);
    expect(inSight(place, { x: 0, y: 0 }, 1, SCREEN)).toBe(false);
    expect(inSight(place, panFor(place), 1, SCREEN)).toBe(true);
    expect(inSight(place, { x: -700, y: 0 }, 1, SCREEN)).toBe(false);
    // Zoomed out to a quarter, the view and the island beside it both show.
    expect(inSight(place, { x: 0, y: 0 }, 0.25, SCREEN)).toBe(true);
    expect(seen({ x: 100, y: 50, w: 200, h: 100 }, { x: 20, y: 10 }, 0.5)).toEqual({
      x: 60,
      y: 30,
      w: 100,
      h: 50,
    });
  });
});

describe("an island's windows", () => {
  const area = windowArea(regionOf(1, freeArea(SCREEN, { x: 0, y: 0 }), SCREEN));
  const apart = (rects: { x: number; y: number; w: number; h: number }[]) =>
    rects.every((a, i) =>
      rects.every(
        (b, j) =>
          i === j || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y,
      ),
    );

  it("lie beside the card's column, inside the island", () => {
    expect(area).toEqual({ x: 1676 + CARD + 2 * GAP, y: 84, w: 1288 - CARD - 3 * GAP, h: 692 });
  });

  it("one opens as a page, two stand side by side", () => {
    expect(layout(0, area)).toEqual([]);
    expect(layout(1, area)).toEqual([{ x: area.x, y: area.y, w: 960, h: 640 }]);
    const two = layout(2, area);
    expect(two.map((r) => r.w)).toEqual([500, 500]);
    expect(two[1]?.x).toBe(area.x + 500 + GAP);
    expect(apart(two)).toBe(true);
  });

  it("three are one large and two stacked, the large one first", () => {
    const [big, top, bottom] = layout(3, area);
    expect(big).toEqual({ x: area.x, y: area.y, w: 600, h: 692 });
    expect(top).toEqual({ x: area.x + 612, y: area.y, w: 400, h: 340 });
    expect(bottom).toEqual({ x: area.x + 612, y: area.y + 352, w: 400, h: 340 });
  });

  it("more stand in a grid that never overlaps and never shrinks a window too far", () => {
    for (const n of [4, 5, 6, 9, 12]) {
      const rects = layout(n, area);
      expect(rects).toHaveLength(n);
      expect(apart(rects), `${n} windows`).toBe(true);
      expect(rects.every((r) => r.w >= 320 && r.h >= 220)).toBe(true);
    }
    expect(layout(4, area).map((r) => [r.x - area.x, r.y - area.y])).toEqual([
      [0, 0],
      [512, 0],
      [0, 352],
      [512, 352],
    ]);
  });
});
