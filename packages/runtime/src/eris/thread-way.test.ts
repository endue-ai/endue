// The way a thread of Eris's work takes (ADR 0760): a bow from her to a window's frame, bent the way
// that keeps it off every other window.
import { describe, expect, it } from "vitest";
import { BENDS, bendOf, bow, lengthOf } from "./thread-way";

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
