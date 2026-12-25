import { describe, expect, it } from "vitest";
import { OneEuro, PointFilter } from "./filter";

describe("OneEuro", () => {
  it("smooths a still hand's jitter away", () => {
    const f = new OneEuro();
    const out: number[] = [];
    for (let i = 0; i < 60; i++) out.push(f.next(0.5 + (i % 2 ? 0.01 : -0.01), i * 33));
    const tail = out.slice(-20);
    expect(Math.max(...tail) - Math.min(...tail)).toBeLessThan(0.01);
  });

  it("follows a fast move closely", () => {
    const f = new OneEuro();
    let last = 0;
    for (let i = 0; i <= 10; i++) last = f.next(i * 0.05, i * 33);
    expect(last).toBeGreaterThan(0.4);
  });

  it("starts again after a reset, and a point filters both axes", () => {
    const f = new OneEuro();
    f.next(0, 0);
    f.next(0.1, 33);
    f.reset();
    expect(f.next(0.9, 66)).toBe(0.9);
    expect(new PointFilter().next(0.2, 0.3, 0)).toEqual({ x: 0.2, y: 0.3 });
  });
});
