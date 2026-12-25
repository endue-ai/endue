// What Data itself says of a file, apart from the file's own text: a message's id and values, which
// the page words in the desk's language (words.js), and its English, which an agent reads. The
// parsers, the schema check and the edits say it, in the worker too, which has no catalog.

/**
 * @typedef {{ id?: string, params?: Record<string, any>, message?: string }} Said
 *   `params`: texts and numbers, another Said, or a list of texts any of which would do. Without an
 *   `id`, `message` is what a program said; without a `message` only the page says it.
 */

/** @param {any} value */
const english = (value) => (Array.isArray(value) ? value.join(" or ") : (value?.message ?? value));

/**
 * @param {string} id
 * @param {string} text Its English, as messages/en.json has it
 * @param {Record<string, any>} [params]
 */
export const said = (id, text, params) => ({
  id,
  message: params
    ? text.replace(/\{(\w+)\}/g, (hole, name) => String(english(params[name]) ?? hole))
    : text,
  ...(params ? { params } : {}),
});

/** What is said by one that holds more: a parse error and its place. @param {Said} one @returns {Said} */
export const only = ({ id, params, message }) => ({ id, params, message });

/**
 * `value`, with every text in it cut to 500 letters: what crosses from the worker is bounded.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function clipped(value) {
  /** @type {any} */
  const any = value;
  if (typeof any === "string") return /** @type {T} */ (any.slice(0, 500));
  if (Array.isArray(any)) return /** @type {T} */ (any.map(clipped));
  if (any === null || typeof any !== "object") return value;
  return /** @type {T} */ (
    Object.fromEntries(Object.entries(any).map(([name, one]) => [name, clipped(one)]))
  );
}

/** An error that says so; `cause` is the one it was made of, whose kind says why (telling.js). */
export class Problem extends Error {
  /** @param {Said} what @param {unknown} [cause] */
  constructor(what, cause) {
    super(what.message, { cause });
    this.said = what;
  }
}

/** @param {unknown} error @returns {Said} */
export const saidOf = (error) =>
  error instanceof Problem
    ? error.said
    : { message: error instanceof Error ? error.message : String(error) };

/** What made `error`, as data: it crosses to and from the worker. @param {unknown} error */
export function madeOf(error) {
  const { code, message } =
    /** @type {{ cause?: { code?: string, message?: string } }} */ (error)?.cause ?? {};
  return code === undefined && message === undefined ? undefined : { code, message };
}

/** Where a text or its bytes stop being what their format allows. */
export class Fail extends Problem {
  /**
   * @param {number} offset
   * @param {string} id
   * @param {string} text
   * @param {Record<string, any>} [params]
   */
  constructor(offset, id, text, params) {
    super(said(id, text, params));
    this.offset = offset;
  }
}

export function cancelled() {
  const error = new Problem(said("status.cancelled", "Opening was cancelled."));
  error.name = "AbortError";
  return error;
}
