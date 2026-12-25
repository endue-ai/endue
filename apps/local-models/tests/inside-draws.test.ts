// @vitest-environment jsdom
// A frame is one instanced draw for each kind of thing shown, however many blocks the model has: a
// 12-block model and a 96-block one cost the same draw calls on WebGPU and on WebGL2, and only the
// instance counts differ.
import "./english";
import { afterEach, describe, expect, it } from "vitest";
import { deepFile, INSIDE_SPECS } from "../dev/inside-models.mjs";
import { createPace } from "../ui/inside/pace.js";
import { sceneOf } from "../ui/inside/parts.js";
import { createStage, type Stage } from "../ui/inside/stage.js";
import { readTable } from "../ui/inside/tensors.js";
import { bytesOf, capsFor, frameQueue, reader } from "./inside-harness.js";

const stages: Stage[] = [];
afterEach(() => {
  for (const s of stages.splice(0)) s.close();
});

const sceneOfBytes = async (bytes: Uint8Array) => sceneOf(await readTable(reader(bytes).readAt));

/** One frame of `scene` in `mode`, with tokens in the context and a pulse climbing: its draws. */
async function drawsOf(scene: Awaited<ReturnType<typeof sceneOfBytes>>, mode: "gpu" | "gl") {
  const forced = capsFor(mode);
  let now = 0;
  const clock = { now: () => now };
  const pace = createPace({ clock });
  pace.token();
  now += 100;
  pace.token();
  const frames = frameQueue();
  const stage = await createStage(scene, {
    caps: forced.caps,
    clock,
    frame: frames.frame,
    hidden: () => false,
    pace,
    shown: () => ({ tokens: 12, fill: 0.25 }),
    label: "Model",
    name: (p) => p.id,
    onPick: () => {},
  });
  stages.push(stage);
  expect(stage.mode).toBe(mode);
  stage.change();
  expect(frames.run()).toBe(1);
  const draws =
    mode === "gpu"
      ? forced.gpu.draws.map((d) => d.instances)
      : forced.gl.draws().map((c) => Number(c.args[3]));
  expect(stage.calls()).toBe(draws.length);
  return draws;
}

describe("drawing a deep model", () => {
  it("draw calls do not grow with the block count", async () => {
    const twelve = await sceneOfBytes(deepFile({ ...INSIDE_SPECS["blocks-96"], layers: 12 }));
    const ninetySix = await sceneOfBytes(bytesOf("blocks-96"));
    expect(twelve.blocks).toBe(12);
    expect(ninetySix.blocks).toBe(96);
    // Embedding, attention, feed-forward, norm, output; the prompt's tokens, the ring, the pulses.
    const kinds = 8;
    for (const mode of ["gpu", "gl"] as const) {
      const few = await drawsOf(twelve, mode);
      const many = await drawsOf(ninetySix, mode);
      expect(few).toHaveLength(kinds);
      expect(many).toHaveLength(kinds);
      expect(few.every((n) => n > 0)).toBe(true);
      // Each draw is instanced: the per-block kinds draw many boxes in one call.
      expect(Math.max(...many)).toBeGreaterThan(96);
      // Only the instance counts differ: more blocks, more instances of the per-block kinds.
      expect(many.reduce((a, b) => a + b, 0)).toBeGreaterThan(few.reduce((a, b) => a + b, 0));
      expect(many.filter((n, i) => n !== few[i]).length).toBeGreaterThan(0);
    }
  });
});
