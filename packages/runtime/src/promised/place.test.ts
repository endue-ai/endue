/** Where a draft's window opens (ADR 0951): beside the call, never over it. */
import { describe, expect, it } from "vitest";
import type { Rect } from "../wm/types";
import { beside } from "./place";

const screen = { w: 1280, h: 800 };
const call: Rect = { x: 44, y: 236, w: 620, h: 410 };
const want = { w: 560, h: 300 };
const apart = (a: Rect, b: Rect) =>
  a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h;

describe("a window beside the call", () => {
  it("opens to its right, level with its top, and the next one below", () => {
    const one = beside(call, screen, want) as Rect;
    expect(one).toEqual({ x: 690, y: 262, w: 560, h: 300 });
    const two = beside(call, screen, { w: 460, h: 460 }, [one]) as Rect;
    expect(two.x).toBe(690);
    expect(two.y).toBe(578);
    expect(apart(two, one)).toBe(true);
    expect(two.y + two.h).toBeLessThanOrEqual(screen.h);
  });

  it("opens on whichever side has the room", () => {
    const right = beside({ ...call, x: 620 }, screen, want) as Rect;
    expect(right.x + right.w).toBeLessThanOrEqual(620);
    const top = beside({ x: 0, y: 20, w: 1280, h: 300 }, screen, want) as Rect;
    expect(top.y).toBeGreaterThanOrEqual(320);
  });

  it.each([
    { x: 0, y: 0, w: 1280, h: 800 },
    { x: 100, y: 60, w: 1100, h: 700 },
  ])("is left where the desk puts it when the call fills the screen", (full) => {
    expect(beside(full, screen, want)).toBeUndefined();
  });

  it("keeps the third in sight, a step over the last, still off the call", () => {
    const taken: Rect[] = [];
    for (let i = 0; i < 4; i++) {
      const next = beside(call, screen, want, taken) as Rect;
      expect(apart(next, call)).toBe(true);
      expect(next.y + next.h).toBeLessThanOrEqual(screen.h);
      expect(next.x + next.w).toBeLessThanOrEqual(screen.w);
      taken.push(next);
    }
  });
});
