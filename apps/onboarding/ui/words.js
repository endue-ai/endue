// The first run's words, in the desk's language (ADR 0250): `messages/<language>.json`, read through
// the SDK's ctx.messages once the app mounts. Scripts and tests that run outside a frame (vitest,
// scripts/eris-voice/record.mjs) hand in a catalog themselves with `catalogWords`.

let lookup = (/** @type {string} */ id) => id;
let current = "en";

/**
 * Use `t` for the words from now on; they are in `language`.
 * @param {(id: string, params?: Record<string, string | number>) => string} t
 * @param {string} language
 */
export function setWords(t, language) {
  lookup = t;
  current = language;
}

/**
 * Message `id`, with `{name}`-style params put in.
 * @param {string} id
 * @param {Record<string, string | number>} [params]
 */
export function t(id, params) {
  return lookup(id, params);
}

/** The language the words are in. */
export function language() {
  return current;
}

/** The languages Eris speaks and hears: her recordings' (ADR 0458). */
export const SPOKEN = ["en", "ko"];

/** The language she speaks and hears now: the words', or English where she does not speak it. */
export function spoken() {
  return SPOKEN.includes(current) ? current : "en";
}

/**
 * A lookup over one catalog, falling back to `fallback` and then to the id, as messageText does.
 * @param {Record<string, string>} catalog
 * @param {Record<string, string>} [fallback]
 */
export function catalogWords(catalog, fallback = {}) {
  return (
    /** @type {string} */ id,
    /** @type {Record<string, string | number> | undefined} */ params,
  ) => {
    const text = catalog[id] ?? fallback[id] ?? id;
    return text.replace(/\{(\w+)\}/g, (whole, key) =>
      params && key in params ? String(params[key]) : whole,
    );
  };
}
