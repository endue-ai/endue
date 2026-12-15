// How a thread of Eris's work is drawn (ADR 0760): her dots along its way, growing out, a light
// running along it while she is there, still and faint once done with, a gap when it failed, and
// shrinking back into her when its task ends.
import { describe, expect, it } from "vitest";
import {
  BODY_GAP,
  drawWay,
  type Inks,
  moving,
  type Pen,
  SPACING,
  spanOf,
  type Way,
} from "./thread-draw";
import { BACK_MS, OUT_MS, PULL_MS } from "./threads";

const INKS: Inks = {
  gold: [232, 201, 138],
  blue: [90, 150, 230],
  grey: [140, 140, 140],
  amber: [230, 160, 40],
  red: [220, 60, 50],
};

/** A pen that keeps each dot it drew: where, how big and in what. */
function pen() {
  const dots: Array<{ x: number; y: number; r: number; fill: string }> = [];
  let fill = "";
  const p: Pen = {
    beginPath: () => {},
    arc: (x: number, y: number, r: number) => {
      dots.push({ x, y, r, fill });
    },
    fill: () => {},
    get fillStyle() {
      return fill;
    },
    set fillStyle(v) {
      fill = String(v);
    },
  } as Pen;
  return { p, dots };
}

const way = (phase: Way["thread"]["phase"], colour: Way["thread"]["colour"] = "gold"): Way => ({
  thread: { id: "1:app:endue.mail", colour, phase, since: 0, calls: 1 },
  from: { x: 0, y: 0 },
  to: { x: 400, y: 0 },
  bend: 0,
});

const alpha = (fill: string) => Number(fill.match(/[\d.]+(?=\)$)/)?.[0] ?? 1);

describe("a thread's dots", () => {
  it("run from outside her body to the frame, a dot every few pixels, with one where it meets it", () => {
    const { p, dots } = pen();
    drawWay(p, way("faded"), INKS, 0, false);
    const line = dots.filter((d) => d.r < 2);
    expect(line[0]?.x).toBeCloseTo(BODY_GAP);
    expect(line.length).toBe(Math.floor((400 - BODY_GAP) / SPACING) + 1);
    expect(dots.at(-1)).toMatchObject({ x: 400, y: 0 });
    // Done with: faint, and still.
    expect(Math.max(...line.map((d) => alpha(d.fill)))).toBeCloseTo(0.4);
    expect(moving("faded")).toBe(false);
  });

  it("grows out over its first moments, and shrinks back into her at the end", () => {
    expect(spanOf(way("out"), 0, false)[1]).toBe(0);
    expect(spanOf(way("out"), OUT_MS / 2, false)[1]).toBeGreaterThan(0.5);
    expect(spanOf(way("out"), OUT_MS, false)[1]).toBe(1);
    expect(spanOf(way("back"), BACK_MS / 2, false)[1]).toBeLessThan(0.5);
    expect(spanOf(way("pulled"), PULL_MS, false)[1]).toBe(0);
    // With reduced motion it is there at once, and gone at once.
    expect(spanOf(way("out"), 0, true)[1]).toBe(1);
    expect(spanOf(way("back"), 0, true)[1]).toBe(0);
  });

  it("carries a light out from her while she is at its place", () => {
    const at = (now: number) => {
      const { p, dots } = pen();
      drawWay(p, way("on"), INKS, now, false);
      const big = dots.filter((d) => d.r > 1.3 && d.r < 2.4);
      return big.reduce((a, d) => a + d.x, 0) / Math.max(1, big.length);
    };
    expect(at(800)).toBeGreaterThan(at(200));
    expect(moving("on")).toBe(true);
  });

  it("has a gap when it failed, and is drawn in its colour", () => {
    const { p, dots } = pen();
    drawWay(p, way("cut", "red"), INKS, 0, false);
    const middle = dots.filter((d) => d.x > 400 * 0.46 && d.x < 400 * 0.54);
    expect(middle).toEqual([]);
    expect(dots.every((d) => d.fill.includes("220") || d.fill.startsWith("#"))).toBe(true);
  });
});

describe("how a thread looks besides its phase (ADR 0767)", () => {
  it("is fainter when calm or dimmed, nothing at all when faint to nothing, and lit clear and bold", () => {
    const at = (look: Parameters<typeof drawWay>[5]) => {
      const { p, dots } = pen();
      drawWay(p, way("faded"), INKS, 0, true, look);
      return dots;
    };
    const plain = at({});
    const calm = at({ faint: 0.6 });
    const dimmed = at({ faint: 0.3 });
    const lit = at({ lit: true });
    const first = (dots: typeof plain) => alpha(dots[0]?.fill ?? "");
    expect(first(calm)).toBeCloseTo(first(plain) * 0.6);
    expect(first(dimmed)).toBeCloseTo(first(plain) * 0.3);
    expect(first(lit)).toBe(1);
    expect(lit[0]?.r).toBeGreaterThan(plain[0]?.r ?? 0);
    expect(lit).toHaveLength(plain.length);
    expect(at({ faint: 0 })).toEqual([]);
  });
});
