// FLV's vocabulary, which the probe (flv.js) and the demuxer (remux/flv.js) both read: AMF0 values
// (onMetaData's script tag), the legacy audio codec ids and an audio tag's sample rates.
import { utf8 } from "../bytes.js";

/** @typedef {import("../bytes.js").Cursor} Cursor */

/** The audio codec of a legacy audio tag, by its four-bit id. */
export const AUDIO_CODECS = /** @type {Record<number, string>} */ ({
  0: "PCM",
  1: "ADPCM",
  2: "MP3",
  3: "PCM",
  4: "Nellymoser",
  5: "Nellymoser",
  6: "Nellymoser",
  7: "A-law",
  8: "μ-law",
  10: "AAC",
  11: "Speex",
  14: "MP3",
});
/** An audio tag's sample rate, by its two-bit flag. */
export const RATES = [5512, 11025, 22050, 44100];

/** One AMF0 value at the cursor; objects and ECMA arrays become plain objects. */
export function amf(/** @type {Cursor} */ c, depth = 0) {
  const type = c.u8();
  const string = () => utf8(c.take(c.u16()));
  /** @returns {Record<string, unknown>} */
  const properties = () => {
    /** @type {Record<string, unknown>} */
    const out = {};
    while (c.left >= 3) {
      const key = string();
      if (key === "" && c.bytes[c.pos] === 9) {
        c.skip(1);
        break;
      }
      out[key] = amf(c, depth + 1);
    }
    return out;
  };
  if (depth > 16) return undefined;
  if (type === 0) return c.f64();
  if (type === 1) return c.u8() !== 0;
  if (type === 2) return string();
  if (type === 3) return properties();
  if (type === 8) {
    c.skip(4);
    return properties();
  }
  if (type === 10) {
    const n = c.u32();
    const items = [];
    for (let i = 0; i < n && c.left > 0; i++) items.push(amf(c, depth + 1));
    return items;
  }
  if (type === 11) {
    const time = c.f64();
    c.skip(2);
    return time;
  }
  if (type === 12) return utf8(c.take(c.u32()));
  return undefined;
}
