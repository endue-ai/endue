// The page's words. `t` is the desk's lookup (ctx.messages.t) once the page has started; before that, and
// in a module's own tests, a message is its id. A module throws a Failure: its English `message` is what
// an agent reads, its `id` and `params` are what the person's page words again in the desk's language.
let lookup = (/** @type {string} */ id, /** @type {Record<string, unknown>} */ _params) => id;
let language = () => "en";

/** @param {{ t(id: string, params?: Record<string, string | number>): string, language(): string }} messages */
export function useMessages(messages) {
  lookup = messages.t;
  language = messages.language;
}

export const t = (
  /** @type {string} */ id,
  /** @type {Record<string, string | number>} */ params = {},
) => lookup(id, params);

/** The desk's language, for numbers. */
export const lang = () => language();

export class Failure extends Error {
  /**
   * @param {string} id the message of the catalog
   * @param {Record<string, any>} params
   * @param {string} english
   */
  constructor(id, params, english) {
    super(english);
    this.id = id;
    this.params = params;
  }
}

/** What the person reads of an error, a status or a reason: a Failure in the desk's language, else its text. */
export function shown(/** @type {any} */ failure) {
  if (!failure?.id) return failure?.message ?? String(failure ?? "");
  const params = Object.fromEntries(
    Object.entries(failure.params).map(([name, value]) => [
      name,
      value instanceof Error ? shown(value) : value,
    ]),
  );
  return t(failure.id, params);
}

/** A sentence the page words again when the language changes. */
export const note = (
  /** @type {string} */ id,
  /** @type {Record<string, any>} */ params,
  /** @type {string} */ english,
) => new Failure(id, params, english);

/** The English of a Failure or a plain text, for a sentence an agent reads. */
export const plain = (/** @type {unknown} */ part) =>
  part instanceof Error ? part.message : String(part);
