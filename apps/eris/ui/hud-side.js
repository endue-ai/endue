// The island's side (ADR 0846, `hud.js`): what every view carries beside its own words. A dot for
// each agent at work and one while a question waits, and her gold as the desk's theme has it,
// since the island's page reads no theme of its own. What the desk hands over is checked here: a
// count that is no count draws nothing, and only a colour is taken as one.

/** @typedef {{ working?: number, waiting?: number, gold?: string, deep?: string }} Side */

/** A dot for each agent at work up to this many; the rest are counted. */
export const DOTS = 5;
/** A colour the desk may hand over for her: a hex or an rgb() of numbers. */
const COLOUR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\))$/i;

/** A whole number of things from what the desk handed over: none for anything else.
 *  @param {unknown} n */
export const whole = (n) =>
  typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;

/**
 * Draw the dots in `dots`: one for each agent at work, the ones past `DOTS` counted, and one more
 * while a question waits.
 * @param {Document} doc
 * @param {HTMLElement} dots
 * @param {number} working
 * @param {number} waiting
 */
export function showDots(doc, dots, working, waiting) {
  /** @type {Array<Node>} */
  const all = Array.from({ length: Math.min(working, DOTS) }, () => doc.createElement("i"));
  if (working > DOTS) all.push(doc.createTextNode(`+${working - DOTS}`));
  if (waiting > 0) {
    const ask = doc.createElement("i");
    ask.className = "ask";
    all.push(ask);
  }
  dots.replaceChildren(...all);
  dots.hidden = all.length === 0;
}

/**
 * Give `root` her gold as the desk's theme has it, or take it back where the desk hands none.
 * @param {HTMLElement} root
 * @param {Side | undefined} side
 */
export function tint(root, side) {
  for (const [token, value] of [
    ["--desk-eris", side?.gold],
    ["--desk-eris-gold-deep", side?.deep],
  ]) {
    if (typeof value === "string" && COLOUR.test(value.trim()))
      root.style.setProperty(String(token), value.trim());
    else root.style.removeProperty(String(token));
  }
}
