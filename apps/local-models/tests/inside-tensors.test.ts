// Inside reads a model file's tensor table on from its header, in ranged chunks: every tensor's name,
// shape, type and offset, and none of the tensor data.
import { describe, expect, it } from "vitest";
import { INSIDE_SPECS, insideFiles } from "../dev/inside-models.mjs";
import { readTable } from "../ui/inside/tensors.js";
import { bytesOf, FILES, reader } from "./inside-harness.js";

describe("the tensor table", () => {
  it("the tensor table is read in ranged chunks, and no tensor data", async () => {
    for (const name of FILES) {
      const file = reader(bytesOf(name));
      const table = await readTable(file.readAt, { chunk: 4096 });
      const spec = INSIDE_SPECS[name];
      expect(table.tensors).toHaveLength(table.header.tensors);
      expect(table.header.meta[`${spec.arch}.block_count`]).toBe(spec.layers);
      for (const tensor of table.tensors) {
        expect(tensor.name).toMatch(
          /^(token_embd|output|output_norm|rope_freqs|blk\.\d+\.\w+)\.weight$/,
        );
        expect(tensor.shape.length).toBeGreaterThan(0);
        expect(tensor.shape.every((n) => Number.isInteger(n) && n > 0)).toBe(true);
        expect(tensor.type).toMatch(/^(F32|Q8_0|Q4_K|Q6_K|IQ4_XS)$/);
        expect(Number.isInteger(tensor.offset)).toBe(true);
        expect(tensor.bytes).toBeGreaterThan(0);
      }
      const first = table.tensors.find((t) => t.name === "token_embd.weight");
      expect(first?.shape).toEqual([spec.embd, spec.vocab]);
      // The file holds the header and the table, padded to where the data would begin.
      expect(table.dataStart).toBe(bytesOf(name).length);
      expect(file.reads.length).toBeGreaterThan(1);
      for (const [offset, length] of file.reads) {
        expect(offset).toBeGreaterThanOrEqual(0);
        expect(length).toBeGreaterThan(0);
        expect(offset).toBeLessThan(table.dataStart);
      }
      const last = table.tensors.reduce((a, b) => (b.offset > a.offset ? b : a));
      expect(table.dataSize).toBe(last.offset + (last.bytes ?? 0));
    }
  });

  it("the committed files are what dev/inside-models.mjs writes", () => {
    const written = insideFiles();
    for (const name of FILES) expect(Buffer.compare(written[name], bytesOf(name))).toBe(0);
  });
});
