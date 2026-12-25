// How wide Eris's island is (`hud.js`), and how long it takes to grow and to shrink. The shell
// moves the edge of its window in that time (`hud_size`), and the page its own words with it.

/** How wide the island is at rest, at rest with something to say, through a turn that stays in the
 *  strip (`hud-live.js`), and come down, in CSS pixels. */
export const REST = 300;
export const SAYING = 420;
export const LIVE = 460;
export const OPEN = 540;
/** Each wing beside a notch, and one with something to say or that says what she is at, where there
 *  is room for it: the shell makes no window wider than `WIDEST`. Words and a clock need as much in
 *  every language: "Thinking" is cut in a wing of 130. */
const WING = 96;
const WORDS = 168;
const WIDEST = 600;
/** The strip's height where the shell names none, and the bounds of what it may name: never
 *  lower than her drawing needs, whatever the menu bar's own height. */
const STRIP = 32;
const STRIPS = [32, 48];
const NOTCHES = [0, 400];

const within = (/** @type {unknown} */ n, /** @type {number[]} */ [low, high], fallback = low) =>
  typeof n === "number" && Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : fallback;

/**
 * The island's width, the notch it leaves free and the strip it fills, from what the shell says of
 * the top of the display. Beside a notch it is wider by a wing on each side; come down it is never
 * narrower than that.
 * @param {{ notch?: unknown, strip?: unknown } | undefined} top
 * @param {boolean} down
 * @param {boolean} saying
 * @param {boolean} [live] her turn stays in the strip
 */
export function sizeOf(top, down, saying, live = false) {
  const notch = within(top?.notch, NOTCHES);
  const free = Math.floor((WIDEST - Math.ceil(notch)) / 2);
  const words = live || saying ? WORDS : 0;
  const wing = Math.max(WING, Math.min(words, free));
  const least = live ? LIVE : saying ? SAYING : REST;
  const beside = Math.max(least, Math.ceil(notch) + 2 * wing);
  return {
    notch,
    strip: within(top?.strip, STRIPS, STRIP),
    wide: down ? Math.max(OPEN, beside) : beside,
  };
}

/**
 * How long a change of size takes: the desk's slow motion, and no time at all where the person
 * wants nothing to move.
 * @param {HTMLElement} root
 * @returns {number} milliseconds
 */
export function growing(root) {
  const win = root.ownerDocument.defaultView;
  if (!win || win.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return 0;
  const said = win.getComputedStyle(root).getPropertyValue("--desk-motion-slow").trim();
  const [, n, unit] = /^(\d*\.?\d+)(ms|s)$/.exec(said) ?? [];
  return n ? Number(n) * (unit === "s" ? 1000 : 1) : 0;
}
