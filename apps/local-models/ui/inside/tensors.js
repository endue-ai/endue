// A GGUF file's tensor table, read on from its header with the same ranged reads: every tensor's name,
// shape, type and offset, and where the tensor data begins. Nothing past the table is asked for, and
// no tensor's data is read.
import { cursor, GgufError, headerAt } from "../gguf.js";
import { tensorBytes, typeName } from "./ggml.js";

/**
 * @typedef {import("../gguf.js").ReadAt} ReadAt
 * @typedef {import("../gguf.js").Header} Header
 * @typedef {{ name: string, shape: number[], type: string, offset: number, bytes: number | undefined }} Tensor
 *   `offset` counts from the start of the tensor data; `bytes` is what its shape and type take.
 * @typedef {{ header: Header, tensors: Tensor[], dataStart: number, dataSize: number }} Table
 *   `dataSize` is the size the table states: the last tensor's offset plus its bytes.
 */

const MAX_DIMS = 4;

/** @param {number} n @param {number} to */
const align = (n, to) => Math.ceil(n / to) * to;

/**
 * Read a file's header and tensor table.
 * @param {ReadAt} readAt @param {{ chunk?: number }} [options] `chunk` is the fewest bytes a read asks for.
 * @returns {Promise<Table>}
 */
export async function readTable(readAt, options = {}) {
  const c = cursor(readAt, options.chunk);
  const header = await headerAt(c);
  const alignment = Number(header.meta["general.alignment"] ?? 32);
  if (!Number.isInteger(alignment) || alignment <= 0 || alignment % 8)
    throw new GgufError("The file's alignment is not one a reader can use");
  /** @type {Tensor[]} */
  const tensors = [];
  for (let i = 0; i < header.tensors; i++) {
    const name = await c.string();
    const dims = await c.u32();
    if (dims < 1 || dims > MAX_DIMS) throw new GgufError(`Tensor ${name} has ${dims} dimensions`);
    const shape = [];
    for (let d = 0; d < dims; d++) shape.push(await c.u64());
    const type = await c.u32();
    const offset = await c.u64();
    tensors.push({ name, shape, type: typeName(type), offset, bytes: tensorBytes(shape, type) });
  }
  const last = tensors.reduce((a, b) => (b.offset >= (a?.offset ?? -1) ? b : a), tensors[0]);
  return {
    header,
    tensors,
    dataStart: align(c.pos, alignment),
    dataSize: last ? last.offset + (last.bytes ?? 0) : 0,
  };
}

/**
 * Each tensor's room in the file: up to the next tensor's offset (its alignment padding with it), the
 * last's its own bytes, so the rooms add up to the data size.
 * @param {Table} table @returns {Map<Tensor, number>}
 */
export function roomsOf(table) {
  const sorted = [...table.tensors].sort((a, b) => a.offset - b.offset);
  /** @type {Map<Tensor, number>} */
  const rooms = new Map();
  sorted.forEach((t, i) => {
    const next = sorted[i + 1];
    rooms.set(t, next ? next.offset - t.offset : (t.bytes ?? 0));
  });
  return rooms;
}
