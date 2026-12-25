// The face Hangul is drawn in. A terminal's cell is as wide as its Latin letters (0.6 em in the
// platform's monospace) and a wide character takes two of them. Kana and Han are one em wide in
// the system's faces; the system's Korean gothic draws a syllable 0.865 em wide, so a third of an
// em of nothing followed every one and Korean read as if it were spaced out. This face is that
// same gothic drawn larger, until a syllable is one em wide as its neighbours' are, and for Hangul
// alone. Where the gothic is not installed the face is none, and Hangul falls to the system's
// choice as before. No terminal and no SDK.

/** The family the terminal's font stack names for Hangul. */
export const HANGUL = "Terminal Hangul";

/**
 * Hangul: its jamo, the compatibility jamo and the syllables. Halfwidth jamo (U+FFA0 on) take one
 * cell, and stay as they are.
 */
export const RANGE = "U+1100-11FF, U+3130-318F, U+A960-A97F, U+AC00-D7FF";

/** How wide the system's gothic draws a syllable, in em: measured, and the same in both weights. */
export const DRAWN = 0.865;

/** How much larger the face draws, so that a syllable is one em wide. */
export const WIDENED = `${Math.round(1000 / DRAWN) / 10}%`;

/** The gothic's two weights by the names the system knows them by, and the weights each answers. */
const SOURCES = Object.freeze([
  Object.freeze({ weight: "100 500", source: 'local("AppleSDGothicNeo-Regular")' }),
  Object.freeze({ weight: "600 900", source: 'local("AppleSDGothicNeo-Bold")' }),
]);

/** @type {WeakSet<object>} */
const given = new WeakSet();

/**
 * Give the page the face, once. Its sources are fonts already on the computer, so it is ready at
 * the first character drawn in it: there is no load to wait for before a terminal measures.
 * @param {{ fonts?: { add?(face: unknown): unknown } }} doc
 * @param {(new (family: string, source: string, descriptors: Record<string, string>) => unknown) | undefined} [Face]
 * @returns {boolean} whether the page has it
 */
export function giveHangul(doc, Face = /** @type {any} */ (globalThis).FontFace) {
  const fonts = doc.fonts;
  if (typeof Face !== "function" || typeof fonts?.add !== "function") return false;
  if (given.has(doc)) return true;
  try {
    for (const { weight, source } of SOURCES) {
      fonts.add(new Face(HANGUL, source, { weight, sizeAdjust: WIDENED, unicodeRange: RANGE }));
    }
  } catch {
    // An engine that knows no such descriptor: Hangul is drawn as it was.
    return false;
  }
  given.add(doc);
  return true;
}

/** A generic family that ends a stack: the face goes before it. */
const GENERIC = /,\s*(monospace|ui-monospace|sans-serif|serif|system-ui|cursive|fantasy)$/iu;

/**
 * A font stack with the face in it: before the generic family that ends it, or last. A stack the
 * person wrote keeps its fonts and their order; what they have no Hangul for is drawn in the face.
 * @param {string} stack
 */
export function withHangul(stack) {
  const named = `"${HANGUL}"`;
  const text = stack.trim().replace(/[\s,]+$/u, "");
  if (text === "") return named;
  if (text.includes(HANGUL)) return text;
  const generic = GENERIC.exec(text);
  if (!generic) return `${text}, ${named}`;
  return `${text.slice(0, generic.index).trimEnd()}, ${named}, ${generic[1]}`;
}
