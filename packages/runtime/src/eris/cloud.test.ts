import { parseColor } from "@endue-ai/ui/theme";
import { describe, expect, test } from "vitest";
import {
  CLOUD,
  Cloud,
  cloudLevels,
  energy,
  PER_STRAND,
  paintCloud,
  SHEETS,
  STRANDS,
} from "./cloud";
import { BODY } from "./draw";
import type { Palette } from "./palette";
import { LOOKS } from "./states";
import type { RingFrame } from "./voice";

const silent = new Array<number>(9).fill(0);
const QUIET: RingFrame["cloud"] = { user: [silent, silent, silent], eris: [0, 0, 0] };
const voiced = new Array<number>(9).fill(0.5);
const palette = {
  gold: "#e8c98a",
  text: "#f3f1ec",
  frost: "#e9edf4",
  moonLit: "#8f87a8",
} as Palette;
const height = (wave: Float32Array) => Math.max(...Array.from(wave, Math.abs));
/** What a paint draws: each particle's distance from her centre, its opacity and its colour. */
function painted(cloud: Cloud, look = LOOKS.idle) {
  const drawn: { far: number; alpha: number; colour: string }[] = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: "",
    cleared: 0,
    clearRect() {
      this.cleared++;
    },
    fillRect(x: number, y: number, w: number, h: number) {
      const far = Math.hypot(x + w / 2 - CLOUD.cx, y + h / 2 - CLOUD.cy);
      drawn.push({ far, alpha: this.globalAlpha, colour: this.fillStyle });
    },
  };
  paintCloud(ctx as unknown as CanvasRenderingContext2D, cloud, look, palette, CLOUD);
  return { drawn, cleared: ctx.cleared };
}

describe("her voice cloud", () => {
  test("is three sheets of ordered strands outside her body, inside its own canvas", () => {
    const cloud = new Cloud();
    cloud.update(16, QUIET, LOOKS.idle);
    expect(cloud.sheets).toHaveLength(SHEETS.length);
    const { drawn, cleared } = painted(cloud);
    expect(cleared).toBe(1);
    expect(drawn).toHaveLength(SHEETS.length * STRANDS * PER_STRAND);
    for (const particle of drawn) {
      expect(particle.far).toBeGreaterThan(BODY.R * 1.2);
      expect(particle.far).toBeLessThan(CLOUD.cx);
    }
  });

  test("is the same cloud every time", () => {
    const frame = () => {
      const cloud = new Cloud();
      for (let i = 0; i < 20; i++) cloud.update(16, QUIET, LOOKS.idle);
      return painted(cloud).drawn;
    };
    expect(frame()).toEqual(frame());
  });

  test("at rest it only breathes; a voice raises waves on the sheet it passes, and lights it", () => {
    const [rest, heard] = [new Cloud(), new Cloud()];
    const outermost: RingFrame["cloud"] = { user: [silent, silent, voiced], eris: [0, 0, 0] };
    for (let i = 0; i < 10; i++) {
      rest.update(16, QUIET, LOOKS.idle);
      heard.update(16, outermost, LOOKS.listening);
    }
    const at = (cloud: Cloud, s: number) => cloud.sheets[s]?.wave ?? new Float32Array(1);
    expect(height(at(rest, 2))).toBeLessThan(0.05);
    expect(height(at(heard, 2))).toBeGreaterThan(height(at(rest, 2)) * 2);
    expect(height(at(heard, 0))).toBeCloseTo(height(at(rest, 0)), 5);
    expect(heard.sheets[2]?.energy).toBeGreaterThan(0.2);
    expect(heard.sheets[0]?.energy).toBe(0);
  });

  test("her own voice raises waves too, with no bands of its own", () => {
    const cloud = new Cloud();
    for (let i = 0; i < 10; i++) cloud.update(16, { ...QUIET, eris: [0.8, 0, 0] }, LOOKS.idle);
    expect(cloud.sheets[0]?.energy).toBeCloseTo(0.8);
    expect(height(cloud.sheets[0]?.wave ?? new Float32Array(1))).toBeGreaterThan(0.05);
    expect(cloud.sheets[0]?.scale).toBeGreaterThan(cloud.sheets[2]?.scale ?? 2);
  });

  test("it draws in while she listens and closes on her while she thinks", () => {
    const size = (look: typeof LOOKS.idle) => {
      const cloud = new Cloud();
      cloud.update(0, QUIET, look);
      return cloud.sheets[1]?.scale ?? 0;
    };
    expect(size(LOOKS.listening)).toBeLessThan(size(LOOKS.idle));
    expect(size(LOOKS.thinking)).toBeLessThan(size(LOOKS.listening));
  });

  test("it is her gold, and the person's silver violet while she listens", () => {
    const cloud = new Cloud();
    cloud.update(16, QUIET, LOOKS.idle);
    const colours = (look: typeof LOOKS.idle) =>
      new Set(painted(cloud, look).drawn.map((p) => p.colour));
    const [hers, theirs] = [colours(LOOKS.idle), colours(LOOKS.listening)];
    expect(hers.size).toBe(SHEETS.length);
    expect([...hers].some((c) => theirs.has(c))).toBe(false);
    // Gold has more red than blue; the silver violet has not.
    const channels = (c: string) => parseColor(c) ?? [];
    for (const c of hers) expect(channels(c)[0]).toBeGreaterThan((channels(c)[2] ?? 0) + 30);
    for (const c of theirs)
      expect(channels(c)[2]).toBeGreaterThanOrEqual((channels(c)[0] ?? 0) - 5);
  });

  test("reduced motion: nothing moves, and a voice only brightens the sheet", () => {
    const cloud = new Cloud();
    cloud.update(16, QUIET, LOOKS.idle, true);
    const before = painted(cloud).drawn;
    for (let i = 0; i < 30; i++) cloud.update(16, { ...QUIET, eris: [1, 1, 1] }, LOOKS.idle, true);
    const after = painted(cloud).drawn;
    expect(after.map((p) => p.far.toFixed(3))).toEqual(before.map((p) => p.far.toFixed(3)));
    expect(after[0]?.alpha).toBeGreaterThan(before[0]?.alpha ?? 1);
  });

  test("names how loud each sheet is: the person's voice negative, hers positive", () => {
    expect(cloudLevels(QUIET)).toBe("0.00 0.00 0.00");
    expect(cloudLevels({ user: [silent, silent, voiced], eris: [0.5, 0, 0] })).toBe(
      `50.00 0.00 ${(-energy(voiced) * 100).toFixed(2)}`,
    );
  });
});
