// @vitest-environment jsdom
// A bar eases to its new length, and the speed counts to its new value, over the motion token's
// time; under reduced motion both change at once and no frame is asked for.
import "./english";
import { afterEach, expect, it } from "vitest";
import type { Sample } from "../ui/live/reading.js";
import { type MountedDock, mountDock, OLLAMA_KEY } from "./dock-harness.js";

let mounted: MountedDock | undefined;
afterEach(async () => {
  await mounted?.close();
  mounted = undefined;
});

/** A sample of the model with its memory at `bytes` and its speed at `tps`. */
function sampleOf(base: Sample, bytes: number, tps: number): Sample {
  const model = base.models.find((m) => m.key === OLLAMA_KEY);
  if (!model) throw new Error("no model");
  const reading = (value: number, unit: string) => ({ value, unit, source: "test", at: base.at });
  return {
    ...base,
    models: [
      {
        ...model,
        readings: {
          ...model.readings,
          memory: reading(bytes, "bytes"),
          generation: reading(tps, "tokens/s"),
        },
      },
    ],
  };
}

const widthOf = (m: MountedDock) =>
  Number.parseFloat(
    m.row(OLLAMA_KEY)?.querySelector<HTMLElement>(".lm-dock-memory .lm-dock-fill")?.style
      .inlineSize ?? "",
  );
const speedOf = (m: MountedDock) =>
  Number.parseFloat(m.row(OLLAMA_KEY)?.querySelector(".lm-dock-speed")?.textContent ?? "");

it("a bar reaches its new length in the motion token's time, and in one step under reduced motion", async () => {
  const GIB = 1024 ** 3;
  for (const motion of ["full", "reduce"] as const) {
    mounted = await mountDock({ servers: ["ollama"], motion, motionMs: 200 });
    const m = mounted;
    await m.begin();
    const base = m.live.latest();
    if (!base) throw new Error("no sample");
    m.dock.draw(sampleOf(base, 8 * GIB, 10));
    while (m.frames.run()) m.clock.advance(250);
    expect(widthOf(m)).toBe(25);
    expect(speedOf(m)).toBe(10);
    const asked = m.frames.asked;

    m.dock.draw(sampleOf(base, 16 * GIB, 40));
    if (motion === "reduce") {
      // At once, with no frame asked for.
      expect(widthOf(m)).toBe(50);
      expect(speedOf(m)).toBe(40);
      expect(m.frames.asked).toBe(asked);
    } else {
      m.frames.run();
      m.clock.advance(50);
      m.frames.run();
      // On its way before the token's time...
      expect(widthOf(m)).toBeGreaterThan(25);
      expect(widthOf(m)).toBeLessThan(50);
      expect(speedOf(m)).toBeGreaterThan(10);
      expect(speedOf(m)).toBeLessThan(40);
      // ...and there after it.
      m.clock.advance(200);
      while (m.frames.run()) m.clock.advance(16);
      expect(widthOf(m)).toBe(50);
      expect(speedOf(m)).toBe(40);
    }
    await m.close();
    mounted = undefined;
  }
});
