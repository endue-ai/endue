import { describe, expect, it } from "vitest";
import { HIDDEN, hiddenOf, hiddenShare } from "./pile";

// When the windows pile up (ADR 0814): how much of a window those drawn over it hide.
const NOTES = { x: 0, y: 0, w: 400, h: 300 };

describe("the share of a window hidden", () => {
  it("is none with nothing over it, and all under a larger window", () => {
    expect(hiddenShare(NOTES, [])).toBe(0);
    expect(hiddenShare(NOTES, [{ x: -10, y: -10, w: 500, h: 400 }])).toBe(1);
  });

  it("counts two windows over the same part once", () => {
    const left = { x: 0, y: 0, w: 200, h: 300 };
    expect(hiddenShare(NOTES, [left, left])).toBe(0.5);
    expect(hiddenShare(NOTES, [left, { x: 200, y: 0, w: 200, h: 150 }])).toBe(0.75);
  });

  it("is none for a window with no size", () => {
    expect(hiddenShare({ x: 0, y: 0, w: 0, h: 300 }, [NOTES])).toBe(0);
  });
});

describe("the windows hidden", () => {
  const shown = (id: string, x: number, z: number) => ({
    id,
    rect: { x, y: x, w: 400, h: 300 },
    z,
  });

  it("are those that windows drawn above cover most of, back to front", () => {
    const front = [shown("c", 40, 3), shown("notes", 0, 1), shown("a", 20, 2), shown("d", 60, 4)];
    expect(hiddenOf(front, new Set(["notes", "a", "c", "d"]))).toEqual(["notes", "a", "c"]);
  });

  it("leave out a window only a little covered, and the windows not asked about", () => {
    const front = [shown("notes", 0, 1), shown("far", 300, 2), shown("pin", 10, 3)];
    expect(hiddenShare(front[0]?.rect ?? NOTES, [front[1]?.rect ?? NOTES])).toBeLessThan(HIDDEN);
    expect(hiddenOf(front, new Set(["notes", "far"]))).toEqual([]);
    expect(hiddenOf(front, new Set(["notes", "far", "pin"]))).toEqual(["notes"]);
  });
});
