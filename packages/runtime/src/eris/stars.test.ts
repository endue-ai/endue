import { describe, expect, test } from "vitest";
import { CLOUD } from "./cloud";
import { BODY } from "./draw";
import type { Palette } from "./palette";
import { paintStars, STARS, starsAt } from "./stars";
import { LOOKS } from "./states";

const palette = {
  gold: "#e8c98a",
  text: "#f3f1ec",
  frost: "#e9edf4",
  moonLit: "#8f87a8",
} as Palette;
/** The stars a paint draws: each one's centre, once per circle drawn there. */
function painted(now: number, body = BODY.R, still = false) {
  const drawn: { x: number; y: number; r: number; alpha: number }[] = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: "",
    beginPath() {},
    fill() {},
    arc(x: number, y: number, r: number) {
      drawn.push({ x: x - CLOUD.cx, y: y - CLOUD.cy, r, alpha: this.globalAlpha });
    },
  };
  paintStars(
    ctx as unknown as CanvasRenderingContext2D,
    CLOUD,
    LOOKS.idle,
    palette,
    body,
    now,
    still,
  );
  return drawn;
}

describe("her small stars", () => {
  test("circle her outside her body, each on its own orbit and at its own pace", () => {
    for (let now = 0; now < 30_000; now += 500) {
      for (const at of starsAt(now)) {
        expect(Math.hypot(at.x, at.y)).toBeLessThan(CLOUD.cx / BODY.R);
        expect(Math.abs(at.near)).toBeLessThanOrEqual(1);
      }
    }
    const [first, later] = [starsAt(0), starsAt(4000)];
    expect(STARS).toHaveLength(3);
    for (let i = 0; i < STARS.length; i++) expect(later[i]).not.toEqual(first[i]);
    expect(new Set(STARS.map((s) => s.period)).size).toBe(STARS.length);
  });

  test("come round to where they started after one period", () => {
    STARS.forEach((star, i) => {
      const [a, b] = [starsAt(0)[i], starsAt(star.period)[i]];
      expect(b?.x).toBeCloseTo(a?.x ?? 0);
      expect(b?.y).toBeCloseTo(a?.y ?? 0);
    });
  });

  test("a star behind her body is not drawn over it; in front of her it is", () => {
    // Find a time each side of an orbit when a star crosses her disc.
    const crossing = (near: boolean) => {
      for (let now = 0; now < 60_000; now += 50) {
        const i = starsAt(now).findIndex(
          (at) => Math.hypot(at.x, at.y) < 0.8 && (near ? at.near > 0.2 : at.near < -0.2),
        );
        if (i >= 0) return { now, at: starsAt(now)[i] };
      }
      return undefined;
    };
    const inside = (now: number) =>
      painted(now).filter((p) => Math.hypot(p.x, p.y) < BODY.R * 0.8 && p.alpha > 0.01);
    const [front, behind] = [crossing(true), crossing(false)];
    expect(front).toBeDefined();
    expect(behind).toBeDefined();
    expect(inside(front?.now ?? 0).length).toBeGreaterThan(0);
    expect(inside(behind?.now ?? 0)).toEqual([]);
  });

  test("reduced motion keeps each where it starts", () => {
    expect(starsAt(9000, true)).toEqual(starsAt(0));
    expect(painted(9000, BODY.R, true)).toEqual(painted(0, BODY.R, true));
  });
});
