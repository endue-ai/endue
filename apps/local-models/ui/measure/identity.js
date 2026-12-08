// What makes a record a file's: the model file by its size, its modified time and a hash of its
// header, wherever it lies, and the load settings its engine was started with.
import { readGguf } from "../gguf.js";
import { fromBase64 } from "../net.js";

/**
 * @typedef {import("../library.js").LocalModel} LocalModel
 * @typedef {{ size: number, modified: string | null, hash: string }} Identity
 * @typedef {{
 *   ctx: number,
 *   gpuLayers: number | null,
 *   threads: number | null,
 *   flashAttention: boolean | null,
 *   cacheType: "f16" | "q8_0" | "q4_0",
 *   mlock: boolean,
 *   mmap: boolean,
 *   batch: number | null,
 *   parallel: number | null,
 * }} Settings
 */

const CHUNK = 1 << 20;

/** @param {Uint8Array} bytes */
export async function sha256(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", /** @type {BufferSource} */ (bytes));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The load settings that make two runs alike; null is what the engine chooses. @param {import("../engine.js").LoadConfig} c @returns {Settings} */
export const settingsOf = (c) => ({
  ctx: c.ctx,
  gpuLayers: c.gpuLayers ?? null,
  threads: c.threads || null,
  flashAttention: c.flashAttention ?? null,
  cacheType: c.cacheType ?? "f16",
  mlock: c.mlock === true,
  mmap: c.mmap !== false,
  batch: c.batch || null,
  parallel: c.parallel || null,
});

/** @param {Settings} a @param {Settings} b */
export const sameSettings = (a, b) =>
  /** @type {(keyof Settings)[]} */ (Object.keys(a)).every((key) => a[key] === b[key]);

/** @param {Identity} a @param {Identity} b */
export const sameFile = (a, b) =>
  a.size === b.size && a.modified === b.modified && a.hash === b.hash;

/**
 * A file's identity now: its header is read, from its start to the end of its metadata.
 * @param {import("../net.js").Bridge} bridge @param {LocalModel} m @returns {Promise<Identity>}
 */
export async function identityOf(bridge, m) {
  const scope = { permission: "fs:read", paths: [m.path] };
  const readAt = async (/** @type {number} */ offset, /** @type {number} */ length) => {
    const params = { path: m.path, offset, length, encoding: "base64", scope };
    return fromBase64((await bridge.call("fs.read", params)).content);
  };
  const { end } = await readGguf(readAt);
  const header = new Uint8Array(end);
  for (let at = 0; at < end; ) {
    const part = await readAt(at, Math.min(CHUNK, end - at));
    if (!part.length) throw new Error("The file ends inside its header");
    header.set(part.subarray(0, end - at), at);
    at += part.length;
  }
  return { size: m.size, modified: m.modified ?? null, hash: await sha256(header) };
}
