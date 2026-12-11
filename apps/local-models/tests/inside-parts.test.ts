// A model file's scene: its parts are the header's (blocks, heads, every tensor, every byte), drawn on
// a log scale of their bytes in the chart colour of the type most of them are stored in.
import "./english";
import { describe, expect, it } from "vitest";
import { INSIDE_SPECS } from "../dev/inside-models.mjs";
import { GGML_TYPES } from "../ui/inside/ggml.js";
import { sceneOf } from "../ui/inside/parts.js";
import { readTable } from "../ui/inside/tensors.js";
import { bytesOf, FILES, type FileName, reader } from "./inside-harness.js";
import { catalog } from "./live-harness.js";

const sceneFor = async (name: FileName) => {
  const table = await readTable(reader(bytesOf(name)).readAt);
  return { table, scene: sceneOf(table) };
};

describe("the scene of a model file", () => {
  it("the scene's parts equal the header's", async () => {
    for (const name of FILES) {
      const { table, scene } = await sceneFor(name);
      const spec = INSIDE_SPECS[name];
      expect(scene.blocks).toBe(spec.layers);
      const attention = scene.parts.filter((p) => p.kind === "attention");
      expect(attention).toHaveLength(spec.layers);
      expect(new Set(attention.map((p) => p.block))).toEqual(
        new Set([...Array(spec.layers).keys()]),
      );
      for (const p of attention) expect(p.heads).toBe(spec.heads);
      for (const kind of ["ffn", "norm"])
        expect(scene.parts.filter((p) => p.kind === kind)).toHaveLength(spec.layers);
      const tensors = scene.parts.flatMap((p) => p.tensors);
      expect(tensors).toHaveLength(table.header.tensors);
      expect(new Set(tensors.map((t) => t.name)).size).toBe(table.header.tensors);
      expect(scene.parts.reduce((sum, p) => sum + (p.bytes ?? 0), 0)).toBe(table.dataSize);
      expect(scene.parts.every((p) => p.stated)).toBe(true);
    }
    // A tensor that fits no part is in Other, so the bytes still add up.
    const { scene } = await sceneFor("mixed");
    expect(scene.parts.find((p) => p.kind === "other")?.tensors.map((t) => t.name)).toEqual([
      "rope_freqs.weight",
    ]);
  });

  it("sizes follow bytes on a logarithmic scale and colour follows the quantisation type", async () => {
    const en = catalog("en");
    expect(en["inside.scale"]).toMatch(/logarithmic/);
    const colours = new Map<FileName, Set<number>>();
    for (const name of FILES) {
      const { scene } = await sceneFor(name);
      for (const a of scene.parts)
        for (const b of scene.parts)
          if ((a.bytes ?? 0) > (b.bytes ?? 0)) expect(a.extent).toBeGreaterThanOrEqual(b.extent);
      const names = new Set(Object.values(GGML_TYPES).map((t) => t.name));
      for (const part of scene.parts) {
        expect(names.has(String(part.type))).toBe(true);
        expect(part.color).toBeGreaterThanOrEqual(1);
        expect(part.color).toBeLessThanOrEqual(10);
      }
      const big = scene.parts.filter((p) => p.kind !== "norm" && p.kind !== "other");
      colours.set(name, new Set(big.map((p) => Number(p.color))));
      expect(scene.types.map((t) => t.name)).toContain(big[0]?.type);
    }
    expect(colours.get("mixed")?.size).toBeGreaterThan(1);
    expect(colours.get("small")?.size).toBe(1);
  });
});
