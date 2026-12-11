// The scene Inside draws, as plain data every drawing mode reads: the parts of a model from the
// bottom up (its token embedding, each block's attention, feed-forward layer and norms, its output,
// and Other for a tensor that fits none), each with its tensors, its bytes in the file, the type
// most of them are stored in and that type's chart colour, and its drawn extent on a log scale.
import { roomsOf } from "./tensors.js";

/**
 * @typedef {import("./tensors.js").Tensor} Tensor
 * @typedef {import("./tensors.js").Table} Table
 * @typedef {"embedding" | "attention" | "ffn" | "norm" | "output" | "other"} PartKind
 * @typedef {{
 *   id: string,
 *   kind: PartKind,
 *   block?: number,
 *   tensors: Tensor[],
 *   bytes?: number,
 *   type?: string,
 *   color?: number,
 *   heads?: number,
 *   stated: boolean,
 *   facts: [string, number][],
 *   extent: number,
 * }} Part `bytes` is undefined where nobody stated it; `stated` is false for a part drawn as an
 *   outline; `facts` are the sizes a server stated, by catalog id; `extent` runs from 0 to 1.
 * @typedef {{
 *   source: "file" | "server",
 *   name: string,
 *   arch: string,
 *   parts: Part[],
 *   blocks: number,
 *   heads?: number,
 *   ctx?: number,
 *   tensorCount?: number,
 *   dataSize?: number,
 *   types: { name: string, color: number }[],
 * }} Scene
 */

/** Part kinds in the order a block holds them, and the order of the stack. */
export const BLOCK_KINDS = /** @type {const} */ (["attention", "ffn", "norm"]);

/** The chart token of each quantisation type, close types sharing one. */
const COLORS = /** @type {Record<string, number>} */ ({
  F32: 1,
  F64: 1,
  I8: 1,
  I16: 1,
  I32: 1,
  I64: 1,
  F16: 2,
  BF16: 2,
  Q8_0: 3,
  Q8_1: 3,
  Q8_K: 3,
  Q6_K: 4,
  Q5_0: 5,
  Q5_1: 5,
  Q5_K: 5,
  Q4_0: 6,
  Q4_1: 6,
  Q4_K: 6,
  IQ4_NL: 7,
  IQ4_XS: 7,
  MXFP4: 7,
  Q3_K: 8,
  IQ3_S: 8,
  IQ3_XXS: 8,
  Q2_K: 9,
  IQ2_XXS: 9,
  IQ2_XS: 9,
  IQ2_S: 9,
});

/** A type's chart token, 1 to 10. @param {string} type */
export const colorOf = (type) => COLORS[type] ?? 10;

/** The smallest drawn extent, so the least part is still seen. */
const LEAST = 0.18;

/**
 * Where a tensor belongs, by its name as llama.cpp's converter writes it.
 * @param {string} name @returns {{ kind: PartKind, block?: number }}
 */
export function partOf(name) {
  const blk = /^blk\.(\d+)\.(.+)$/.exec(name);
  if (blk) {
    const block = Number(blk[1]);
    const rest = blk[2];
    if (/(^|_)norm\b|_norm\./.test(rest)) return { kind: "norm", block };
    if (rest.startsWith("attn_")) return { kind: "attention", block };
    if (rest.startsWith("ffn_") || rest.startsWith("exp_probs")) return { kind: "ffn", block };
    return { kind: "other" };
  }
  if (/^(token_embd|token_types|position_embd)[._]/.test(name)) return { kind: "embedding" };
  if (/^output([._]|$)/.test(name)) return { kind: "output" };
  return { kind: "other" };
}

/** A part's id. @param {PartKind} kind @param {number} [block] */
export const partId = (kind, block) => (block === undefined ? kind : `block.${block}.${kind}`);

/** A number a header key holds, or the first of a per-block list. @param {unknown} v @param {number} [block] */
function countOf(v, block) {
  if (typeof v === "number") return v;
  const values = /** @type {{ values?: unknown[] }} */ (v)?.values;
  const at = Array.isArray(values) ? values[block ?? 0] : undefined;
  return typeof at === "number" ? at : undefined;
}

/**
 * Each part's drawn extent on a log scale of bytes: more bytes are never drawn smaller. Parts with no
 * bytes stated take the middle.
 * @param {Part[]} parts
 */
export function scaleParts(parts) {
  const known = /** @type {number[]} */ (
    parts.map((p) => p.bytes).filter((b) => typeof b === "number" && b > 0)
  );
  const lo = Math.log10(Math.min(...known));
  const hi = Math.log10(Math.max(...known));
  for (const part of parts) {
    const b = part.bytes;
    if (typeof b !== "number" || b <= 0) part.extent = typeof b === "number" ? LEAST : 0.5;
    else part.extent = hi > lo ? LEAST + ((Math.log10(b) - lo) / (hi - lo)) * (1 - LEAST) : 1;
  }
  return parts;
}

/** The types in a scene, most bytes first, for the legend. @param {Part[]} parts */
export function typesOf(parts) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  for (const p of parts)
    for (const t of p.tensors) seen.set(t.type, (seen.get(t.type) ?? 0) + (t.bytes ?? 0));
  return [...seen].sort((a, b) => b[1] - a[1]).map(([name]) => ({ name, color: colorOf(name) }));
}

/**
 * The scene of a model file: its parts from the header's keys and the tensor table.
 * @param {Table & { rooms?: Map<Tensor, number> }} table A split file's parts bring their rooms.
 * @param {string} [name]
 * @returns {Scene}
 */
export function sceneOf(table, name) {
  const { meta } = table.header;
  const arch = typeof meta["general.architecture"] === "string" ? meta["general.architecture"] : "";
  const blocks = countOf(meta[`${arch}.block_count`]) ?? 0;
  const headsKey = meta[`${arch}.attention.head_count`];
  const rooms = table.rooms ?? roomsOf(table);
  /** @type {Map<string, Part>} */
  const byId = new Map();
  /** @param {PartKind} kind @param {number} [block] */
  const make = (kind, block) => {
    const id = partId(kind, block);
    const part = /** @type {Part} */ ({
      id,
      kind,
      ...(block === undefined ? {} : { block }),
      tensors: [],
      bytes: 0,
      stated: true,
      facts: [],
      extent: 0,
      ...(kind === "attention" ? { heads: countOf(headsKey, block) } : {}),
    });
    byId.set(id, part);
    return part;
  };
  make("embedding");
  for (let b = 0; b < blocks; b++) for (const kind of BLOCK_KINDS) make(kind, b);
  make("output");
  for (const tensor of table.tensors) {
    const at = partOf(tensor.name);
    const fits = at.block === undefined || at.block < blocks;
    const part =
      byId.get(partId(fits ? at.kind : "other", fits ? at.block : undefined)) ?? make("other");
    part.tensors.push(tensor);
    part.bytes = (part.bytes ?? 0) + (rooms.get(tensor) ?? 0);
  }
  const parts = [...byId.values()];
  for (const part of parts) {
    /** @type {Map<string, number>} */
    const by = new Map();
    for (const t of part.tensors) by.set(t.type, (by.get(t.type) ?? 0) + (t.bytes ?? 0));
    const [most] = [...by].sort((a, b) => b[1] - a[1]);
    if (most) Object.assign(part, { type: most[0], color: colorOf(most[0]) });
  }
  return {
    source: "file",
    name: name ?? (typeof meta["general.name"] === "string" ? meta["general.name"] : arch),
    arch,
    parts: scaleParts(parts),
    blocks,
    heads: countOf(headsKey),
    ctx: countOf(meta[`${arch}.context_length`]),
    tensorCount: table.header.tensors,
    dataSize: table.dataSize,
    types: typesOf(parts),
  };
}
