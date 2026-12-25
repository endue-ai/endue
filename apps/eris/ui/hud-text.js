// What Eris's island writes out of what the desk hands it (`hud.js`): her line in parts, with the
// number to say set apart, and a timer's time left as a clock reads it.

/** The number said to confirm an act (ADR 0444): two or three digits. */
const CODE = /\d{2,3}/g;

/**
 * The line in parts, the number to say set apart while it waits for one: `code` where the desk says
 * which it is, so that no price or name in the question passes for it.
 * @param {string} line
 * @param {string} ring
 * @param {number} [code]
 * @returns {Array<{ text: string, code: boolean }>}
 */
export function lineParts(line, ring, code) {
  if (ring !== "asking") return [{ text: line, code: false }];
  const number = code ? new RegExp(`(?<!\\d)${Math.floor(code)}(?!\\d)`, "g") : CODE;
  /** @type {Array<{ text: string, code: boolean }>} */
  const parts = [];
  let at = 0;
  for (const match of line.matchAll(number)) {
    const index = match.index ?? 0;
    if (index > at) parts.push({ text: line.slice(at, index), code: false });
    parts.push({ text: match[0], code: true });
    at = index + match[0].length;
  }
  if (at < line.length || parts.length === 0) parts.push({ text: line.slice(at), code: false });
  return parts;
}

/**
 * The time left on a timer as a clock reads it: 4:05, 1:02:09; never below 0:00.
 * @param {number} ms
 * @returns {string}
 */
export function leftText(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
