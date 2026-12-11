import { describe, expect, test } from "vitest";
import { BREATH, DRAW_IN, SWELL_HEAR, SWELL_SAY, Swell } from "./swell";
import { MAX_DISPLACEMENT, type RingFrame } from "./voice";

type Rings = Pick<RingFrame, "disp" | "glow" | "mode">;
const flat = new Array<number>(9).fill(0);
const rings = (disp: number[], mode: RingFrame["mode"]): Rings => ({
  disp,
  glow: disp.map((d) => Math.min(1, Math.abs(d) / MAX_DISPLACEMENT)),
  mode,
});
/** Her own voice at full strength in the inner rings; the person's in the outer ones. */
const HERS = rings(
  [1, 1, 1, 0, 0, 0, 0, 0, 0].map((e) => e * MAX_DISPLACEMENT),
  "speaking",
);
const THEIRS = rings(
  [0, 0, 0, 0, 0, 0, -1, -1, -1].map((e) => e * MAX_DISPLACEMENT),
  "listening",
);
/** Run `frames` for `ms` at 60 a second and give the sizes of her body on the way. */
const run = (swell: Swell, frames: Rings, ms: number, mull = 0, from = 0) => {
  const sizes: number[] = [];
  for (let t = from; t <= from + ms; t += 16) sizes.push(swell.update(frames, mull, t).scale[0]);
  return sizes;
};

describe("her body swells with a voice", () => {
  test("quiet, she only breathes: by a little, slowly", () => {
    const sizes = run(new Swell(), rings(flat, "idle"), 9000);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(1 + BREATH * 1.2);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(1 - BREATH * 1.2);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeGreaterThan(BREATH);
  });

  test("her own voice swells her as it leaves her core, and she settles when it stops", () => {
    const swell = new Swell();
    const sizes = run(swell, HERS, 1500);
    expect(sizes.at(-1)).toBeCloseTo(1 + SWELL_SAY, 1);
    // Elastic: she passes the size she settles at, but by little.
    expect(Math.max(...sizes)).toBeGreaterThan(1 + SWELL_SAY);
    expect(Math.max(...sizes)).toBeLessThan(1 + SWELL_SAY * 1.2);
    expect(run(swell, rings(flat, "idle"), 1500, 0, 1516).at(-1)).toBeCloseTo(1, 1);
  });

  test("the person's voice swells her when it reaches her outer shell, by less", () => {
    const sound = (frames: Rings) => {
      const swell = new Swell();
      run(swell, frames, 1500);
      return swell.update(frames, 0, 1516);
    };
    const heard = sound(THEIRS);
    expect(heard.scale[0]).toBeCloseTo(1 + SWELL_HEAR, 1);
    expect(heard.hear).toBe(1);
    expect(heard.say).toEqual([0, 0, 0]);
    expect(heard.scale[0]).toBeLessThan(sound(HERS).scale[0]);
  });

  test("the inner shells swell a little more than the outer one with her voice", () => {
    const swell = new Swell();
    run(swell, HERS, 800);
    const { scale, say } = swell.update(HERS, 0, 816);
    expect(say[2]).toBe(1);
    expect(scale[2]).toBeGreaterThan(scale[0]);
    expect(scale[1]).toBeGreaterThanOrEqual(scale[0]);
  });

  test("a cue's wave in the quiet rings lights the shells but does not swell her", () => {
    const cue = { ...HERS, mode: "thinking" as const };
    const swell = new Swell();
    const sizes = run(swell, cue, 1500);
    expect(Math.max(...sizes)).toBeLessThan(1.02);
    expect(swell.update(cue, 0, 1516).say[2]).toBe(1);
  });

  test("she draws in while she thinks", () => {
    const sizes = run(new Swell(), rings(flat, "thinking"), 1500, 1);
    expect(sizes.at(-1)).toBeCloseTo(1 - DRAW_IN, 1);
  });

  test("a long frame does not throw her: she stays between rest and the swell", () => {
    const swell = new Swell();
    const sizes = [0, 100, 200, 300, 2000, 2100, 9000].map(
      (t) => swell.update(HERS, 0, t).scale[0],
    );
    for (const size of sizes) {
      expect(size).toBeGreaterThan(0.95);
      expect(size).toBeLessThan(1 + SWELL_SAY * 1.25);
    }
  });

  test("reduced motion: she keeps her size, and the shells still brighten", () => {
    const swell = new Swell();
    for (let t = 0; t <= 800; t += 16) swell.update(HERS, 0, t, true);
    const still = swell.update({ ...HERS, disp: flat }, 0, 816, true);
    expect(still.scale).toEqual([1, 1, 1]);
    expect(still.say[2]).toBe(1);
  });
});
