import { describe, expect, it } from "vitest";
import { hand } from "./hand-test";
import { poseOf } from "./poses";

describe("poseOf", () => {
  it("reads each shape of the table", () => {
    expect(poseOf(hand("open"))).toBe("open");
    expect(poseOf(hand("fist"))).toBe("fist");
    expect(poseOf(hand("point"))).toBe("point");
    expect(poseOf(hand("pinch"))).toBe("pinch");
    expect(poseOf(hand("middle-pinch"))).toBe("middle-pinch");
    expect(poseOf(hand("call"))).toBe("call");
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
