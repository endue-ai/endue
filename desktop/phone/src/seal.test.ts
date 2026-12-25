// Acceptance test of #1278 (JV-08): the page seals and opens as the desk does (ADR 0645). The same
// vectors.json is met by crates/desk-phone/tests/seal.rs, so the two ends agree byte for byte.
import { describe, expect, it } from "vitest";
import {
  chachaBlock,
  fromB64url,
  fromUtf8,
  openBytes,
  poly1305,
  sealBytes,
  sealWithNonce,
  toB64url,
  utf8,
} from "./seal.js";
import vectors from "./vectors.json";

const hex = (text: string) =>
  Uint8Array.from(text.match(/../g) ?? [], (h) => Number.parseInt(h, 16));
const toHex = (bytes: Uint8Array) =>
  [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

describe("the page's ChaCha20-Poly1305", () => {
  it("meets RFC 8439's block function (2.3.2) and Poly1305 (2.5.2)", () => {
    const key = hex("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f");
    const block = chachaBlock(key, 1, hex("000000090000004a00000000"));
    expect(toHex(block).slice(0, 32)).toBe("10f1e7e4d13b5915500fdd1fa32071c4");
    const tag = poly1305(
      hex("85d6be7857556d337f4452fe42d506a80103808afb0db2fd4abff6af4149f51b"),
      utf8("Cryptographic Forum Research Group"),
    );
    expect(toHex(tag)).toBe("a8061dc1305136c6c22b8baf0c0127a9");
  });

  it("meets RFC 8439's AEAD vector (2.8.2)", () => {
    const v = vectors.rfc8439;
    const sealed = sealWithNonce(hex(v.key), hex(v.nonce), hex(v.aad), utf8(v.plain));
    expect(toHex(fromB64url(sealed.c) as Uint8Array)).toBe(v.sealed);
    expect(fromUtf8(openBytes(hex(v.key), hex(v.aad), sealed) as Uint8Array)).toBe(v.plain);
  });

  it("seals a request as the desk opens it, and refuses one changed or sent elsewhere", () => {
    const v = vectors.request;
    const key = fromB64url(v.key) as Uint8Array;
    const nonce = fromB64url(v.sealed.n) as Uint8Array;
    expect(sealWithNonce(key, nonce, v.aad, utf8(v.plain))).toEqual(v.sealed);
    expect(fromUtf8(openBytes(key, v.aad, v.sealed) as Uint8Array)).toBe(v.plain);
    // Another path, another phone, a flipped bit or another key: nothing opens.
    expect(openBytes(key, v.aad.replace("/api/say", "/api/stop"), v.sealed)).toBeNull();
    expect(openBytes(key, v.aad.replace("Zt3kQ9-x_2a", "AAAAAAAAAAA"), v.sealed)).toBeNull();
    const flipped = fromB64url(v.sealed.c) as Uint8Array;
    flipped[0] = (flipped[0] ?? 0) ^ 1;
    expect(openBytes(key, v.aad, { n: v.sealed.n, c: toB64url(flipped) })).toBeNull();
    expect(openBytes(new Uint8Array(32), v.aad, v.sealed)).toBeNull();
    expect(openBytes(key, v.aad, { n: "", c: "" })).toBeNull();
  });

  it("never seals twice under one nonce", () => {
    const key = new Uint8Array(32).fill(7);
    const a = sealBytes(key, "phone/x/event", utf8("same"));
    const b = sealBytes(key, "phone/x/event", utf8("same"));
    expect(a.n).not.toBe(b.n);
    expect(fromUtf8(openBytes(key, "phone/x/event", a) as Uint8Array)).toBe("same");
  });
});
