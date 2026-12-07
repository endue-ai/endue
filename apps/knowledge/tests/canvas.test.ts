import { describe, expect, it } from "vitest";
import { draw } from "../ui/canvas.js";

/** A scene of `n` things on a diagonal, that counts how often their sizes are read. */
function scene(n: number) {
  let reads = 0;
  const ids = Array.from({ length: n }, (_, i) => `ticket:${i}`);
  const r = new Proxy(
    ids.map((_, i) => 1 + (i % 7)),
    {
      get(target, key) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads += 1;
        return Reflect.get(target, key);
      },
    },
  );
  const at = Float32Array.from(ids, (_, i) => i * 20);
  return {
    scene: {
      ids,
      kinds: ids.map(() => "ticket"),
      labels: ids,
      tokens: ids.map(() => "--desk-text"),
      x: at,
      y: at,
      r: r as unknown as Float32Array,
      edges: new Int32Array(0),
      spawned: new Uint8Array(0),
      index: new Map(ids.map((id, i) => [id, i])),
    },
    reads: () => reads,
  };
}

/** A canvas that only keeps the labels it was given. */
function canvas() {
  const labels: string[] = [];
  const known: Record<string, unknown> = {
    fillText: (text: string) => void labels.push(text),
    measureText: () => ({ width: 10 }),
  };
  const context = new Proxy(known, {
    get: (target, key) => target[String(key)] ?? (() => {}),
    set: () => true,
  });
  return { context: context as unknown as CanvasRenderingContext2D, labels };
}

describe("the graph's drawing", () => {
  it("labels the biggest, and looks for them once a scene", () => {
    const drawn = scene(200);
    const { context, labels } = canvas();
    const colors = { background: "", edge: "", accent: "", mark: "", text: "", font: "" };
    const frame = () => {
      const before = drawn.reads();
      draw(
        context,
        drawn.scene,
        { x: 0, y: 0, k: 1 },
        { ...colors, colors: new Map() },
        { width: 4000, height: 4000, ratio: 1, hover: -1, selected: -1 },
      );
      return drawn.reads() - before;
    };
    const first = frame();
    expect(labels).toEqual([6, 13, 20, 27, 34, 41, 48, 55].map((i) => `ticket:${i}`));
    // Each thing's circle and the eight labels: no sort.
    expect(frame()).toBe(208);
    expect(first).toBeGreaterThan(400);
  });
});
