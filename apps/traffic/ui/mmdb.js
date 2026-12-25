// An address database in the open MaxMind DB format (`.mmdb`), read a range at a time: the metadata at
// its end, a binary tree walked by the address's bits, and the data section its leaves point into.
// Nothing here asks the bridge; the file is a source of byte ranges. A file that is not one is refused
// with a code, never an exception.
import { blocksOf } from "./mmdb-blocks.js";

/**
 * A file's bytes, a range at a time.
 * @typedef {{ size: number, read(offset: number, length: number): Promise<Uint8Array> }} Source
 * @typedef {{ type: string, built: number, description: string, languages: string[],
 *   ipVersion: 4 | 6, nodeCount: number, recordSize: number }} Metadata
 * @typedef {"unreadable" | "noMetadata" | "metadata" | "recordSize" | "cut" | "damaged" | "empty"} Refusal
 */

const MARKER = [0xab, 0xcd, 0xef, ...new TextEncoder().encode("MaxMind.com")];
/** The metadata is in the file's last 128 KiB. */
const TAIL = 128 * 1024;
const SIZES = [24, 28, 32];
/** How deep a value may nest, and how many tree nodes the first records are looked for in. */
const DEEP = 32;
const SEARCH = 20_000;

export class Refused extends Error {
  /** @param {Refusal} code */
  constructor(code) {
    super(`not a database Traffic can read: ${code}`);
    this.code = code;
  }
}

const text = new TextDecoder();

/**
 * Values of the data section's types, from bytes at `base` on: a map, an array, a string, a number or
 * a boolean. Bytes, 128-bit numbers and the like are skipped (undefined).
 * @param {(offset: number, length: number) => Promise<Uint8Array>} bytes @param {number} base
 */
function decoderOf(bytes, base) {
  const one = async (/** @type {number} */ at) => (await bytes(base + at, 1))[0] ?? 0;
  const number = (/** @type {Uint8Array} */ b) => b.reduce((sum, byte) => sum * 256 + byte, 0);

  /** @returns {Promise<[unknown, number]>} the value and where the next starts */
  async function decode(/** @type {number} */ at, depth = 0) {
    if (depth > DEEP) throw new Refused("damaged");
    const control = await one(at++);
    let type = control >> 5;
    if (type === 1) {
      const extra = ((control >> 3) & 3) + 1;
      const b = await bytes(base + at, extra);
      const high = extra === 4 ? 0 : control & 7;
      const add = [0, 2048, 526_336, 0][extra - 1] ?? 0;
      const [value] = await decode(number(b) + high * 256 ** extra + add, depth + 1);
      return [value, at + extra];
    }
    if (type === 0) type = 7 + (await one(at++));
    let size = control & 31;
    if (size >= 29) {
      const extra = size - 28;
      size = [29, 285, 65_821][extra - 1] + number(await bytes(base + at, extra));
      at += extra;
    }
    const end = at + size;
    switch (type) {
      case 2:
        return [text.decode(await bytes(base + at, size)), end];
      case 3:
      case 15: {
        if (size !== (type === 3 ? 8 : 4)) throw new Refused("damaged");
        const view = new DataView((await bytes(base + at, size)).slice().buffer);
        return [type === 3 ? view.getFloat64(0) : view.getFloat32(0), end];
      }
      case 5:
      case 6:
      case 9:
      case 8: {
        if (size > (type === 9 ? 8 : type === 5 ? 2 : 4)) throw new Refused("damaged");
        let value = size === 0 ? 0 : number(await bytes(base + at, size));
        if (type === 8 && size === 4 && value >= 2 ** 31) value -= 2 ** 32;
        return [Number.isSafeInteger(value) ? value : undefined, end];
      }
      case 7: {
        /** @type {Record<string, unknown>} */
        const map = {};
        let next = at;
        for (let pair = 0; pair < size; pair++) {
          const [key, after] = await decode(next, depth + 1);
          const [value, last] = await decode(after, depth + 1);
          if (typeof key !== "string") throw new Refused("damaged");
          if (value !== undefined) map[key] = value;
          next = last;
        }
        return [map, next];
      }
      case 11: {
        const list = [];
        let next = at;
        for (let item = 0; item < size; item++) {
          const [value, after] = await decode(next, depth + 1);
          list.push(value);
          next = after;
        }
        return [list, next];
      }
      case 14:
        return [size !== 0, at];
      case 4:
      case 10:
        return [undefined, end];
      default:
        throw new Refused("damaged");
    }
  }
  return decode;
}

/** Where the metadata starts: just after the last marker in the file's tail. */
function metadataStart(/** @type {Uint8Array} */ tail) {
  for (let at = tail.length - MARKER.length; at >= 0; at--)
    if (MARKER.every((byte, i) => tail[at + i] === byte)) return at + MARKER.length;
  return -1;
}

/** @param {any} raw @returns {Metadata} */
function metadataOf(raw) {
  const whole = (/** @type {unknown} */ n) => Number.isSafeInteger(n) && Number(n) > 0;
  if (raw?.binary_format_major_version !== 2 || !whole(raw.node_count))
    throw new Refused("metadata");
  if (!SIZES.includes(raw.record_size)) throw new Refused("recordSize");
  if (raw.ip_version !== 4 && raw.ip_version !== 6) throw new Refused("metadata");
  if (typeof raw.database_type !== "string" || !Number.isFinite(raw.build_epoch))
    throw new Refused("metadata");
  return {
    ...{ type: raw.database_type, built: raw.build_epoch * 1000 },
    description: typeof raw.description?.en === "string" ? raw.description.en : "",
    languages: Array.isArray(raw.languages)
      ? raw.languages.filter((l) => typeof l === "string")
      : [],
    ...{ ipVersion: raw.ip_version, nodeCount: raw.node_count, recordSize: raw.record_size },
  };
}

/**
 * Open a database: its metadata read and checked, and the tree's end where the data section starts.
 * @param {Source} source
 * @returns {Promise<{ db: Awaited<ReturnType<typeof readerOf>> } | { refused: Refusal }>}
 */
export async function openMmdb(source) {
  try {
    return { db: await readerOf(source) };
  } catch (error) {
    if (error instanceof Refused) return { refused: error.code };
    return { refused: "unreadable" };
  }
}

/** @param {Source} source */
async function readerOf(source) {
  const bytes = blocksOf(source);
  const from = Math.max(0, source.size - TAIL);
  const tail = await source.read(from, source.size - from);
  const start = metadataStart(tail);
  if (start < 0) throw new Refused("noMetadata");
  const inTail = async (/** @type {number} */ at, /** @type {number} */ length) => {
    if (at < 0 || at + length > tail.length) throw new Refused("metadata");
    return tail.subarray(at, at + length);
  };
  const [raw] = await decoderOf(
    inTail,
    start,
  )(0).catch(() => {
    throw new Refused("metadata");
  });
  const metadata = metadataOf(raw);
  const { nodeCount, recordSize, ipVersion } = metadata;
  const nodeBytes = recordSize / 4;
  const treeSize = nodeCount * nodeBytes;
  if (source.size < treeSize + 16 || from + start - MARKER.length < treeSize + 16)
    throw new Refused("cut");
  if ((await bytes(treeSize, 16)).some((byte) => byte !== 0)) throw new Refused("damaged");
  const decode = decoderOf(bytes, treeSize + 16);

  /** The record a node holds for a bit. */
  async function next(/** @type {number} */ node, /** @type {number} */ bit) {
    const b = await bytes(node * nodeBytes, nodeBytes);
    const at = (/** @type {number} */ i) => b[i] ?? 0;
    const three = (/** @type {number} */ i) => at(i) * 65_536 + at(i + 1) * 256 + at(i + 2);
    if (recordSize === 24) return three(bit ? 3 : 0);
    if (recordSize === 32) return at(bit * 4) * 2 ** 24 + three(bit * 4 + 1);
    return bit ? (at(3) & 15) * 2 ** 24 + three(4) : (at(3) >> 4) * 2 ** 24 + three(0);
  }

  /** What a record past the tree points at. */
  async function data(/** @type {number} */ record) {
    const [value] = await decode(record - nodeCount - 16);
    return value;
  }

  /** @type {Promise<number> | undefined} */
  let four;
  /** Where IPv4 addresses start in an IPv6 tree: 96 bits of zero down. */
  const fourStart = () => {
    four ??= (async () => {
      let node = 0;
      for (let i = 0; i < 96 && node < nodeCount; i++) node = await next(node, 0);
      return node;
    })();
    return four;
  };

  return {
    metadata,
    /**
     * The record for an address's bytes (4 or 16), or null when the file holds none.
     * @param {number[] | Uint8Array} address
     */
    async lookup(address) {
      if (ipVersion === 4 && address.length !== 4) return null;
      let node = ipVersion === 6 && address.length === 4 ? await fourStart() : 0;
      const bits = address.length * 8;
      for (let i = 0; i < bits && node < nodeCount; i++)
        node = await next(node, ((address[i >> 3] ?? 0) >> (7 - (i & 7))) & 1);
      return node > nodeCount ? data(node) : null;
    },
    /** The first records the tree leads to, the leftmost first: what the file holds. */
    async first(/** @type {number} */ wanted) {
      const found = [];
      const stack = [0];
      for (let visits = 0; stack.length > 0 && visits < SEARCH && found.length < wanted; visits++) {
        const node = /** @type {number} */ (stack.pop());
        const [left, right] = [await next(node, 0), await next(node, 1)];
        for (const record of [left, right])
          if (record > nodeCount && found.length < wanted) found.push(await data(record));
        if (right < nodeCount) stack.push(right);
        if (left < nodeCount) stack.push(left);
      }
      return found;
    },
  };
}
