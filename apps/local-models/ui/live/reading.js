// What a live reading is: a value with its unit, what gave it and when it was read, or why there is
// none, as the id of a sentence in the catalog. A number that is not there is never made up, and
// never 0.

/**
 * @typedef {{ value: number | string, unit: string, source: string, at: number }} Known
 * @typedef {{ missing: string }} Missing
 * @typedef {Known | Missing} Reading
 * @typedef {Record<string, Reading>} Readings
 * @typedef {{ key: string, name: string, server: string, readings: Readings }} ModelReadings
 * @typedef {{ at: number, answering: boolean, busy?: string[], models: ModelReadings[] }} Sample
 *   `busy`: the models whose server is answering a request now.
 * @typedef {number | null | undefined} Field A number; null when it is there and cannot be read;
 *   undefined when it is not there.
 * @typedef {{ setTimeout(fn: () => void, ms: number): any, clearTimeout(id: any): void, now(): number }} Clock
 */

/** Why a reading is not there. */
export const REASONS = Object.freeze({
  /** The server has no such answer, or the answer no such field. */
  server: "live.missing.server",
  /** The field is there and is no number, or the answer was cut short. */
  unreadable: "live.missing.unreadable",
  /** The server did not answer. */
  offline: "live.missing.offline",
  /** The server has answered nothing to measure yet. */
  first: "live.missing.first",
  /** No process of this person's holds the server's port. */
  process: "live.missing.process",
  ended: "live.missing.ended",
  /** The server runs on another computer. */
  remote: "live.missing.remote",
  /** The person has not allowed the program that reads it. */
  permission: "live.missing.permission",
  memory: "live.missing.memory",
  pressure: "live.missing.pressure",
  free: "live.missing.free",
  swap: "live.missing.swap",
  gpu: "live.missing.gpu",
});

/** @type {Clock} */
export const CLOCK = Object.freeze({
  setTimeout: (/** @type {() => void} */ fn, /** @type {number} */ ms) =>
    globalThis.setTimeout(fn, ms),
  clearTimeout: (/** @type {any} */ id) => globalThis.clearTimeout(id),
  now: () => Date.now(),
});

/** @param {string} reason @returns {Missing} */
export const missing = (reason) => ({ missing: reason });

/** A value as a field: counts and sizes are never negative. @param {unknown} value @returns {Field} */
export const fieldOf = (value) =>
  value === undefined
    ? undefined
    : typeof value === "number" && Number.isFinite(value) && value >= 0
      ? value
      : null;

/**
 * A field as a reading, or why there is none.
 * @param {Field} field @param {string} unit @param {string} source @param {number} at
 * @returns {Reading}
 */
export function readingOf(field, unit, source, at) {
  if (field === undefined) return missing(REASONS.server);
  if (field === null) return missing(REASONS.unreadable);
  return { value: field, unit, source, at };
}
