// The way to an island glides (ADR 0804): steps on the desk's clock through the real window
// manager, slowing as it arrives; a hand ends it, and reduced motion makes it one pan.
import { describe, expect, it } from "vitest";
import { panOf } from "../shell/Pan";
import { Ticker } from "../shell/ticker";
import { islandDesk } from "./fixtures";
import { GLIDE_MS, type GlideCtx, glide } from "./glide";

const TO = { x: -1600, y: 0 };

/** A desk whose canvas moves: its ticker runs on the test's clock. */
async function moving(reduced = false) {
  const d = await islandDesk();
  const ctx: GlideCtx = {
    store: d.store,
    wm: d.wm,
    ticker: new Ticker(d.clock),
    reduced: () => reduced,
  };
  const pan = () => panOf(d.store.get());
  /** Let `frames` frames of 16 ms pass, each with what it asked of the window manager in. */
  const frames = async (n: number) => {
    const seen: number[] = [];
    for (let i = 0; i < n; i++) {
      d.clock.advance(16);
      await d.settle();
      seen.push(pan().x);
    }
    return seen;
  };
  return { ...d, ctx, pan, frames };
}

describe("a glide of the canvas", () => {
  it("moves there frame by frame, fast first and slow as it arrives", async () => {
    const d = await moving();
    const done = glide(d.ctx, TO);
    const seen = await d.frames(Math.ceil(GLIDE_MS / 16) + 2);
    expect(await done).toBe(true);
    expect(d.pan()).toEqual(TO);
    // Never back, never past.
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]).toBeLessThanOrEqual(seen[i - 1] as number);
      expect(seen[i]).toBeGreaterThanOrEqual(TO.x);
    }
    // Half the way within the first quarter of the time: it slows as it arrives.
    expect(seen[4]).toBeLessThan(TO.x / 2);
    expect(new Set(seen).size).toBeGreaterThan(8);
  });

  it("is one pan with reduced motion, and when there is nowhere to go", async () => {
    const d = await moving(true);
    expect(await glide(d.ctx, TO)).toBe(true);
    expect(d.pan()).toEqual(TO);
    const still = await moving();
    await still.wm.edit([{ op: "pan", to: TO }]);
    expect(await glide(still.ctx, TO)).toBe(true);
    expect(still.pan()).toEqual(TO);
  });

  it("ends where a hand takes the canvas", async () => {
    const d = await moving();
    const done = glide(d.ctx, TO);
    await d.frames(4);
    await d.wm.edit([{ op: "pan-by", by: { x: 30, y: 12 } }]);
    const held = d.pan();
    await d.frames(Math.ceil(GLIDE_MS / 16) + 2);
    expect(await done).toBe(false);
    expect(d.pan()).toEqual(held);
  });

  it("gives way to a newer glide", async () => {
    const d = await moving();
    const first = glide(d.ctx, TO);
    await d.frames(4);
    const second = glide(d.ctx, { x: 0, y: -300 });
    await d.frames(Math.ceil(GLIDE_MS / 16) + 2);
    expect(await first).toBe(false);
    expect(await second).toBe(true);
    expect(d.pan()).toEqual({ x: 0, y: -300 });
  });
});
