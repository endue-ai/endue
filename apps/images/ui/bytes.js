// Bytes: readers for both byte orders, inflate through DecompressionStream, and the error a decoder
// throws with the sentence the person reads.

/**
 * A decoder's failure: `message` is the English sentence an agent reads, `id` and `params` what the
 * details view words in the desk's language (decoders run in a worker too, so it is plain data).
 */
export class Unreadable extends Error {
  /** @param {string} message @param {string} id @param {Record<string, string | number>} [params] */
  constructor(message, id, params) {
    super(message);
    this.id = id;
    this.params = params;
  }
}

/** @param {string} message @param {string} id @param {Record<string, string | number>} [params] @returns {never} */
export const fail = (message, id, params) => {
  throw new Unreadable(message, id, params);
};

/** @param {Uint8Array} bytes @param {number} at @param {number} length */
export const ascii = (bytes, at, length) => {
  let text = "";
  for (let i = at; i < Math.min(bytes.length, at + length); i++)
    text += String.fromCharCode(bytes[i] ?? 0);
  return text;
};

/** Whether `bytes` holds `magic` (a string of byte values, or numbers) at `at`. */
export const has = (
  /** @type {Uint8Array} */ bytes,
  /** @type {number} */ at,
  /** @type {string | number[]} */ magic,
) => {
  const values = typeof magic === "string" ? Array.from(magic, (c) => c.charCodeAt(0)) : magic;
  if (at + values.length > bytes.length) return false;
  return values.every((v, i) => bytes[at + i] === v);
};

/**
 * Readers that never throw a RangeError: past the end they fail with words.
 * @param {Uint8Array} bytes
 * @param {boolean} [le] little-endian
 */
export function reader(bytes, le = true) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const need = (/** @type {number} */ at, /** @type {number} */ n) => {
    if (at < 0 || at + n > bytes.length)
      fail("The file ends before its header does.", "fail.headerEnds");
  };
  /** @param {(at: number) => number} read @param {number} n */
  const checked = (read, n) => (/** @type {number} */ at) => {
    need(at, n);
    return read(at);
  };
  return {
    bytes,
    le,
    length: bytes.length,
    u8: checked((at) => view.getUint8(at), 1),
    i8: checked((at) => view.getInt8(at), 1),
    u16: checked((at) => view.getUint16(at, le), 2),
    i16: checked((at) => view.getInt16(at, le), 2),
    u32: checked((at) => view.getUint32(at, le), 4),
    i32: checked((at) => view.getInt32(at, le), 4),
    f32: checked((at) => view.getFloat32(at, le), 4),
    f64: checked((at) => view.getFloat64(at, le), 8),
    u64: (/** @type {number} */ at) => {
      need(at, 8);
      const hi = view.getUint32(le ? at + 4 : at, le);
      const lo = view.getUint32(le ? at : at + 4, le);
      return hi * 2 ** 32 + lo;
    },
    view,
  };
}

/**
 * Inflate zlib ("deflate") or gzip data with the platform's DecompressionStream.
 * @param {Uint8Array} bytes
 * @param {"deflate" | "gzip" | "deflate-raw"} format
 */
export async function inflate(bytes, format) {
  // No Blob: reading a Blob's stream fails in a WebKit worker of a sandboxed frame.
  const stream = new DecompressionStream(format);
  const writer = stream.writable.getWriter();
  // Written and read at once: a stream that is not read applies back pressure and never ends. A
  // write that fails fails the readable too, which is where the error is reported.
  const written = writer
    .write(/** @type {Uint8Array<ArrayBuffer>} */ (bytes))
    .then(() => writer.close())
    .catch(() => {});
  const out = new Uint8Array(await new Response(stream.readable).arrayBuffer());
  await written;
  return out;
}

/** The extension of a file name, lower case, without the dot ("" when it has none). */
export const extensionOf = (/** @type {string} */ name) => {
  const base = name.slice(name.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot + 1).toLowerCase();
};

export { sizeText } from "./words.js";
