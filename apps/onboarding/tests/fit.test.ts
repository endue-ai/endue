import { describe, expect, it } from "vitest";
import { ABOVE_DOCK, BOTTOM, fitFor, GAP, MIN_SCALE, ORB, orbMargin, TOP } from "../ui/fit.js";

// The first run fits its window from 1024x500 up (#161 finding 7): the orb gives way, the caption,
// the form and the choices along the edge keep their size. The page-level check is
// packages/runtime/e2e/first-run-fits.spec.ts.

describe("the stage fitted to the window", () => {
  it("keeps the whole orb where there is room", () => {
    expect(fitFor({ height: 950, rest: 244 })).toEqual({ scale: 1, bottom: BOTTOM });
  });

  it("shrinks the orb by what the caption, the form and the edge leave", () => {
    const rest = 96 + 8 + 82;
    const fit = fitFor({ height: 500, rest, edge: 32, edgeBottom: ABOVE_DOCK, frame: true });
    expect(fit.bottom).toBe(ABOVE_DOCK + 32 + GAP);
    const room = 500 - TOP - fit.bottom - rest;
    expect(fit.scale).toBeCloseTo(room / ORB, 2);
    expect(TOP + ORB * fit.scale + rest + fit.bottom).toBeLessThanOrEqual(500);
  });

  // The page scrolled by a pixel where the orb's rounded box came out taller than its room (the
  // sign-in at 1280x800 and at 1024x500, once its buttons were the kit's).
  it("never lays the stage out taller than the window, at any height and any content", () => {
    for (let height = 500; height <= 1100; height += 7) {
      for (let rest = 80; rest <= 420; rest += 13) {
        for (const edge of [0, 32, 77]) {
          for (const frame of [false, true]) {
            const fit = fitFor({ height, rest, edge, frame });
            const orb = ORB + 2 * orbMargin(fit.scale);
            const fits = TOP + orb + rest + fit.bottom <= height;
            // Below her least size the orb no longer gives way: the window is smaller than any desk's.
            if (fit.scale > MIN_SCALE)
              expect(fits, `${height} ${rest} ${edge} ${frame}`).toBe(true);
            expect(orb).toBeLessThanOrEqual(Math.ceil(ORB * fit.scale));
            expect(Number.isInteger(orbMargin(fit.scale))).toBe(true);
          }
        }
      }
    }
  });

  it("leaves the whole orb without a margin, and takes back all the room of a scaled one", () => {
    expect(orbMargin(1)).toBe(0);
    expect(ORB + 2 * orbMargin(0.5)).toBe(ORB / 2);
    expect(ORB + 2 * orbMargin(MIN_SCALE)).toBeLessThanOrEqual(ORB * MIN_SCALE);
  });

  it("keeps clear of the frame's dock once the desk's frame is up", () => {
    expect(fitFor({ height: 800, rest: 200, frame: true }).bottom).toBe(ABOVE_DOCK);
    expect(fitFor({ height: 800, rest: 200 }).bottom).toBe(BOTTOM);
  });

  it("never makes the orb smaller than its least", () => {
    expect(fitFor({ height: 500, rest: 600 }).scale).toBe(MIN_SCALE);
  });
});
