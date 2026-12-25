import { describe, expect, it } from "vitest";
import { along, curveOf, share } from "./universal-chart-marks";

// The marks' own measures (ADR 0894): a curve shows no value it was not given.
type Point = [number, number];

/** The curve's points and handles: `M` and every `C` of its path. */
const parts = (path: string) =>
  [...path.matchAll(/-?[\d.]+,-?[\d.]+/g)].map((m) => m[0].split(",").map(Number) as Point);

/** Heights along the curve, sixteen between each two points. */
function heights(path: string): Array<{ y: number; between: [number, number] }> {
  const [start, ...rest] = parts(path);
  const out: Array<{ y: number; between: [number, number] }> = [];
  let from = start as Point;
  for (let i = 0; i + 2 < rest.length; i += 3) {
    const [a, b, to] = [rest[i], rest[i + 1], rest[i + 2]] as [Point, Point, Point];
    for (let t = 0; t <= 1; t += 1 / 16) {
      const u = 1 - t;
      const y = u ** 3 * from[1] + 3 * u * u * t * a[1] + 3 * u * t * t * b[1] + t ** 3 * to[1];
      out.push({ y, between: [Math.min(from[1], to[1]), Math.max(from[1], to[1])] });
    }
    from = to;
  }
  return out;
}

describe("a chart's marks", () => {
  it("a curve passes through every value, and past none between two", () => {
    // Peaks, a flat run, a cliff and a slow end: where a plain smooth curve shoots over.
    const ys = [100, 20, 180, 180, 180, 0, 190, 185, 60];
    const points = ys.map((y, i): Point => [i * 75, y]);
    const path = curveOf(points);
    const [start, ...rest] = parts(path);
    expect([start, ...rest.filter((_, i) => i % 3 === 2)]).toEqual(points);
    const all = heights(path);
    expect(all).toHaveLength(8 * 17);
    for (const { y, between } of all) {
      expect(y).toBeGreaterThanOrEqual(between[0] - 0.2);
      expect(y).toBeLessThanOrEqual(between[1] + 0.2);
    }
  });

  it("two points are a straight line, one a point, none nothing", () => {
    expect(curveOf([])).toBe("");
    expect(curveOf([[300, 40]])).toBe("M300.0,40.0");
    const path = curveOf([
      [0, 200],
      [600, 50],
    ]);
    for (const [i, { y }] of heights(path).entries())
      expect(y).toBeCloseTo(200 - (150 * i) / 16, 0);
  });

  it("two values at one place make no broken path", () => {
    const path = curveOf([
      [0, 10],
      [0, 90],
      [10, 20],
    ]);
    expect(path).not.toMatch(/NaN|Infinity/);
  });

  it("a line's first and last stand at the plot's edges, one alone in its middle", () => {
    expect([along(0, 5), along(2, 5), along(4, 5), along(0, 1)]).toEqual([0, 0.5, 1, 0.5]);
  });

  it("a value's share of the plot is between its two ends, and an axis of one value holds", () => {
    expect(share(5, { min: 0, max: 10 })).toBe(0.5);
    expect(share(-10, { min: -10, max: 10 })).toBe(0);
    expect(share(3, { min: 3, max: 3 })).toBe(0);
  });
});
