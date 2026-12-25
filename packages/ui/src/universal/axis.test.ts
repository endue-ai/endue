import { describe, expect, it } from "vitest";
import { axisOf } from "./axis";

// A chart's value axis (ADR 0887): a few round numbers that hold every value.
describe("a chart's value axis", () => {
  it("steps by 1, 2 or 5 times a power of ten and holds the least and the most", () => {
    expect(axisOf(0, 9)).toEqual({ min: 0, max: 10, ticks: [0, 5, 10] });
    expect(axisOf(0, 7)).toEqual({ min: 0, max: 8, ticks: [0, 2, 4, 6, 8] });
    expect(axisOf(0, 100)).toEqual({ min: 0, max: 100, ticks: [0, 50, 100] });
    expect(axisOf(0, 1_200_000).ticks).toEqual([0, 500_000, 1_000_000, 1_500_000]);
  });

  it("goes under zero for values under zero, and keeps zero a tick", () => {
    expect(axisOf(-3, 9)).toEqual({ min: -5, max: 10, ticks: [-5, 0, 5, 10] });
    expect(axisOf(-40, 0).ticks).toEqual([-40, -30, -20, -10, 0]);
  });

  it("steps by a fraction without a float's noise", () => {
    expect(axisOf(0, 0.35).ticks).toEqual([0, 0.1, 0.2, 0.3, 0.4]);
    expect(axisOf(0, 0.007).ticks).toEqual([0, 0.002, 0.004, 0.006, 0.008]);
  });

  it("has a line above zero when every value is zero, and never more than six ticks", () => {
    expect(axisOf(0, 0)).toEqual({ min: 0, max: 1, ticks: [0, 1] });
    for (const most of [1, 3, 7.5, 11, 49, 99, 101, 12_345, 0.0123])
      expect(axisOf(0, most).ticks.length, String(most)).toBeLessThanOrEqual(6);
  });
});
