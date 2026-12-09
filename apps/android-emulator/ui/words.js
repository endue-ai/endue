// The page's words. `t` is the desk's lookup (ctx.messages.t) once the page has started; before that, and
// in a module's own tests, a message is its id. A module throws a Failure: its English `message` is what an
// agent reads, its `id` and `params` are what the person's page words again in the desk's language.
let lookup = (/** @type {string} */ id) => id;

/** @param {{ t(id: string, params?: Record<string, string | number>): string }} messages */
export function useMessages(messages) {
  lookup = messages.t;
}

export const t = (
  /** @type {string} */ id,
  /** @type {Record<string, string | number>} */ params = {},
) => lookup(id, params);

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

/** What the person reads of an error or a status: a Failure in the desk's language, else its message. */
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

/** A status the page words again when the language changes. */
export const note = (
  /** @type {string} */ id,
  /** @type {Record<string, any>} */ params,
  /** @type {string} */ english,
) => new Failure(id, params, english);
