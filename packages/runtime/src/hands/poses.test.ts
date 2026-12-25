import { describe, expect, it } from "vitest";
import { ASPECT, hand as camera, type Shape } from "./hand-test";
import { at, J, poseOf, sizeOf, squared } from "./poses";
import type { Hand } from "./types";

/** A hand as its shape is measured. */
const hand = (shape: Shape, cx?: number, cy?: number, s?: number): Hand =>
  squared(camera(shape, cx, cy, s), ASPECT);

/** `h` turned by `degrees` about its wrist, x and y in one unit. */
function turned(h: Hand, degrees: number): Hand {
  const a = (degrees * Math.PI) / 180;
  const w = h.points[J.Wrist] ?? { x: 0, y: 0 };
  const points = h.points.map((p) => {
    const [x, y] = [p.x - w.x, p.y - w.y];
    return {
      ...p,
      x: w.x + x * Math.cos(a) - y * Math.sin(a),
      y: w.y + x * Math.sin(a) + y * Math.cos(a),
    };
  });
  return { ...h, points };
}

describe("poseOf", () => {
  it("reads each shape of the table", () => {
    expect(poseOf(hand("open"))).toBe("open");
    expect(poseOf(hand("fist"))).toBe("fist");
    expect(poseOf(hand("point"))).toBe("point");
    expect(poseOf(hand("pinch"))).toBe("pinch");
    expect(poseOf(hand("middle-pinch"))).toBe("middle-pinch");
    expect(poseOf(hand("call"))).toBe("call");
  });

  it("reads a flat palm, its fingers together and its thumb along it, as an open one", () => {
    expect(poseOf(hand("flat"))).toBe("open");
    expect(poseOf(hand("flat", 0.5, 0.5, 0.25))).toBe("open");
  });

  it("reads a call sign whose thumb stays near the hand, and none with the thumb folded in", () => {
    const call = hand("call");
    const base = at(call, J.IndexMcp);
    const tip = at(call, J.ThumbTip);
    const away = (sizes: number) => {
      const k = (sizes * sizeOf(call)) / Math.hypot(tip.x - base.x, tip.y - base.y);
      const near = { ...tip, x: base.x + (tip.x - base.x) * k, y: base.y + (tip.y - base.y) * k };
      return { ...call, points: call.points.map((p, i) => (i === J.ThumbTip ? near : p)) };
    };
    expect(poseOf(away(0.5))).toBe("call");
    expect(poseOf(away(0.4))).toBe("none");
  });

  it("reads a shape alike however the hand is turned in the picture", () => {
    for (const shape of ["open", "flat", "fist", "point", "pinch", "call"] as const)
      for (const degrees of [-60, -30, 30, 60])
        expect(poseOf(turned(hand(shape), degrees)), `${shape} at ${degrees}`).toBe(
          poseOf(hand(shape)),
        );
  });

  it("measures a hand across the camera's picture as long as one up it", () => {
    const upright = hand("open");
    const across = turned(upright, 90);
    // As the camera gives it: fractions of the picture's width and of its height.
    const given = { ...across, points: across.points.map((p) => ({ ...p, x: p.x / ASPECT })) };
    expect(sizeOf(squared(given, ASPECT))).toBeCloseTo(sizeOf(upright), 5);
    expect(sizeOf(given)).toBeLessThan(sizeOf(upright) * 0.8);
  });

  it("leaves the shapes macOS reacts to alone", () => {
    expect(poseOf(hand("victory"))).toBe("reserved");
  });

  it("reads a hand near the camera as one far from it", () => {
    expect(poseOf(hand("point", 0.5, 0.5, 0.25))).toBe("point");
    expect(poseOf(hand("pinch", 0.5, 0.5, 0.05))).toBe("pinch");
  });

  it("reads nothing of a hand the tracker barely found", () => {
    const h = hand("open");
    const faint = { ...h, points: h.points.map((p, i) => (i < 8 ? { ...p, c: 0 } : p)) };
    expect(poseOf(faint)).toBe("none");
  });
});
