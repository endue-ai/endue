// The phone page's seal (ADR 0645): ChaCha20-Poly1305 (RFC 8439) under the phone's key, as the
// desk seals (crates/desk-phone/src/seal.rs). The page is served over plain HTTP on the local
// network, where Web Crypto is not available (it needs a secure context), so the cipher is here.
// Messages are short: Poly1305 runs on BigInt.

const SIGMA = [0x61707865, 0x3320646e, 0x79622d32, 0x6b206574];
const P1305 = (1n << 130n) - 5n;
const CLAMP = 0x0ffffffc0ffffffc0ffffffc0fffffffn;
const MASK128 = (1n << 128n) - 1n;

const rotl = (v, n) => (v << n) | (v >>> (32 - n));

/** Little-endian 32-bit words of `bytes` from `at`. */
function le32(bytes, at, count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const o = at + i * 4;
    out.push(bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24));
  }
  return out;
}

function quarter(s, a, b, c, d) {
  s[a] = (s[a] + s[b]) | 0;
  s[d] = rotl(s[d] ^ s[a], 16);
  s[c] = (s[c] + s[d]) | 0;
  s[b] = rotl(s[b] ^ s[c], 12);
  s[a] = (s[a] + s[b]) | 0;
  s[d] = rotl(s[d] ^ s[a], 8);
  s[c] = (s[c] + s[d]) | 0;
  s[b] = rotl(s[b] ^ s[c], 7);
}

/** One 64-byte ChaCha20 block of `key` (32 bytes) at `counter` for `nonce` (12 bytes). */
export function chachaBlock(key, counter, nonce) {
  const state = [...SIGMA, ...le32(key, 0, 8), counter | 0, ...le32(nonce, 0, 3)];
  const s = state.slice();
  for (let i = 0; i < 10; i++) {
    quarter(s, 0, 4, 8, 12);
    quarter(s, 1, 5, 9, 13);
    quarter(s, 2, 6, 10, 14);
    quarter(s, 3, 7, 11, 15);
    quarter(s, 0, 5, 10, 15);
    quarter(s, 1, 6, 11, 12);
    quarter(s, 2, 7, 8, 13);
    quarter(s, 3, 4, 9, 14);
  }
  const out = new Uint8Array(64);
  for (let i = 0; i < 16; i++) {
    const v = (s[i] + state[i]) | 0;
    out[i * 4] = v & 0xff;
    out[i * 4 + 1] = (v >>> 8) & 0xff;
    out[i * 4 + 2] = (v >>> 16) & 0xff;
    out[i * 4 + 3] = (v >>> 24) & 0xff;
  }
  return out;
}

/** `data` XORed with the ChaCha20 stream from block `counter`. */
function chachaXor(key, counter, nonce, data) {
  const out = new Uint8Array(data.length);
  for (let at = 0, block = counter; at < data.length; at += 64, block++) {
    const stream = chachaBlock(key, block, nonce);
    for (let i = 0; i < 64 && at + i < data.length; i++) out[at + i] = data[at + i] ^ stream[i];
  }
  return out;
}

function leBig(bytes) {
  let x = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) x = (x << 8n) | BigInt(bytes[i]);
  return x;
}

function bigLe(x, length) {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return out;
}

/** The Poly1305 tag of `message` under the one-time `key` (32 bytes). */
export function poly1305(key, message) {
  const r = leBig(key.subarray(0, 16)) & CLAMP;
  const s = leBig(key.subarray(16, 32));
  let acc = 0n;
  for (let at = 0; at < message.length; at += 16) {
    const block = message.subarray(at, at + 16);
    acc = ((acc + leBig(block) + (1n << BigInt(8 * block.length))) * r) % P1305;
  }
  return bigLe((acc + s) & MASK128, 16);
}

/** What the tag covers: the additional data and the ciphertext, each padded to 16, and their lengths. */
function macData(aad, ciphertext) {
  const pad = (n) => (16 - (n % 16)) % 16;
  const size = aad.length + pad(aad.length) + ciphertext.length + pad(ciphertext.length) + 16;
  const out = new Uint8Array(size);
  out.set(aad, 0);
  const at = aad.length + pad(aad.length);
  out.set(ciphertext, at);
  out.set(bigLe(BigInt(aad.length), 8), size - 16);
  out.set(bigLe(BigInt(ciphertext.length), 8), size - 8);
  return out;
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let differ = 0;
  for (let i = 0; i < a.length; i++) differ |= a[i] ^ b[i];
  return differ === 0;
}

export const utf8 = (text) => new TextEncoder().encode(text);
export const fromUtf8 = (bytes) => new TextDecoder().decode(bytes);

/** Unpadded base64url. */
export function toB64url(bytes) {
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Bytes of unpadded base64url; null when it is not. */
export function fromB64url(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1)
    return null;
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** The associated data as bytes: text is UTF-8. */
const bytesOf = (aad) => (typeof aad === "string" ? utf8(aad) : aad);

/** `plain` sealed with `key` for `aad` (text or bytes) under `nonce`: `{ n, c }`. */
export function sealWithNonce(key, nonce, aad, plain) {
  const otk = chachaBlock(key, 0, nonce).subarray(0, 32);
  const ciphertext = chachaXor(key, 1, nonce, plain);
  const tag = poly1305(otk, macData(bytesOf(aad), ciphertext));
  const both = new Uint8Array(ciphertext.length + 16);
  both.set(ciphertext, 0);
  both.set(tag, ciphertext.length);
  return { n: toB64url(nonce), c: toB64url(both) };
}

/** A new random key, as the desk keeps one. */
export function newKey() {
  return toB64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** `plain` sealed with `key` for `aad` under a fresh random nonce. */
export function sealBytes(key, aad, plain) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  return sealWithNonce(key, nonce, aad, plain);
}

/** The plain bytes of `sealed`, or null when it was not sealed with `key` for `aad`. */
export function openBytes(key, aad, sealed) {
  const nonce = fromB64url(sealed?.n);
  const both = fromB64url(sealed?.c);
  if (nonce?.length !== 12 || !both || both.length < 16) return null;
  const ciphertext = both.subarray(0, both.length - 16);
  const otk = chachaBlock(key, 0, nonce).subarray(0, 32);
  const tag = poly1305(otk, macData(bytesOf(aad), ciphertext));
  if (!sameBytes(tag, both.subarray(both.length - 16))) return null;
  return chachaXor(key, 1, nonce, ciphertext);
}
