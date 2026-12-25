// A file's bytes in blocks kept in memory, so that the walks down a database's tree, which all start
// at its top, read each block of it once. The oldest block goes first.

/** A block's bytes, and how many blocks are kept: 8 KiB each, 4 MiB in all. */
const BLOCK = 8 * 1024;
const KEEP = 512;

/** @param {import("./mmdb.js").Source} source */
export function blocksOf(source) {
  /** @type {Map<number, Promise<Uint8Array>>} */
  const kept = new Map();

  function block(/** @type {number} */ index) {
    const had = kept.get(index);
    if (had) {
      kept.delete(index);
      kept.set(index, had);
      return had;
    }
    const want = Math.min(BLOCK, source.size - index * BLOCK);
    const read = source.read(index * BLOCK, want).then((bytes) => {
      if (bytes.length < want) throw new Error("the file is shorter than it says");
      return bytes;
    });
    kept.set(index, read);
    read.catch(() => kept.delete(index));
    if (kept.size > KEEP) kept.delete(/** @type {number} */ (kept.keys().next().value));
    return read;
  }

  /**
   * The bytes from `offset` on, `length` of them.
   * @param {number} offset @param {number} length @returns {Promise<Uint8Array>}
   */
  return async function bytes(offset, length) {
    if (offset < 0 || length < 0 || offset + length > source.size) throw new RangeError("outside");
    if (length === 0) return new Uint8Array();
    const first = Math.floor(offset / BLOCK);
    const last = Math.floor((offset + length - 1) / BLOCK);
    if (first === last) {
      const at = offset - first * BLOCK;
      return (await block(first)).subarray(at, at + length);
    }
    const out = new Uint8Array(length);
    for (let index = first; index <= last; index++) {
      const from = Math.max(offset, index * BLOCK);
      const to = Math.min(offset + length, (index + 1) * BLOCK);
      const got = await block(index);
      out.set(got.subarray(from - index * BLOCK, to - index * BLOCK), from - offset);
    }
    return out;
  };
}
