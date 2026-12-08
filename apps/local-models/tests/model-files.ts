// Model files of a made-up home folder's library: a real header, and no disk space for the rest.
import { join } from "node:path";
import { modelMeta, writeGguf } from "../dev/gguf-write.mjs";

export const GB = 1_000_000_000;

export type File = { name: string; size: number };
export const QWEN = { name: "Qwen3 4B", size: 2.5 * GB };

/** Where a file of the library lies, from the home folder. */
export const pathOf = ({ name }: File) =>
  `.endue/local-models/models/org/repo/${name.replace(/\W+/g, "-")}-Q4_K_M.gguf`;

export function putFile(home: string, file: File) {
  const meta = modelMeta({
    arch: "qwen3",
    name: file.name,
    sizeLabel: "4B",
    fileType: 15,
    ctx: 262144,
    layers: 36,
    embd: 2560,
    heads: 32,
    kvHeads: 8,
  });
  writeGguf(join(home, pathOf(file)), meta, file.size);
}
