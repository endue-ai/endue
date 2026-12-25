// The page's words. `t` is the desk's lookup (ctx.messages.t) once the page has started; before that, and
// in a module's own tests, a message is its id. A module throws a Failure: its English `message` is what
// an agent reads, its `id` and `params` are what the person's page words again in the desk's language.
// Why it failed is the error it was made of, which the kit words (docs/design/errors.md).
import { caught, worded } from "@endue-ai/ui";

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

/** A sentence the page words again when the language changes. */
export class Note extends Error {
  /**
   * @param {string} id the message of the catalog
   * @param {Record<string, any>} params
   * @param {string} english
   * @param {ErrorOptions} [options]
   */
  constructor(id, params, english, options) {
    super(english, options);
    this.id = id;
    this.params = params;
  }
}

/** What the explorer could not do. */
export class Failure extends Note {
  /**
   * @param {string} id @param {Record<string, any>} params @param {string} english
   * @param {unknown} [cause] the bridge's error, or another app's, that says why
   */
  constructor(id, params, english, cause) {
    const said = cause === undefined ? english : worded(english, cause, "en").message;
    super(id, params, said, { cause });
  }
}

/** What the person reads of a sentence, a status or a reason: in the desk's language, else its text. */
export function shown(/** @type {any} */ said) {
  if (!said?.id) return said?.message ?? String(said ?? "");
  const params = Object.fromEntries(
    Object.entries(said.params).map(([name, value]) => [
      name,
      value instanceof Error ? shown(value) : value,
    ]),
  );
  return t(said.id, params);
}

/** @param {string} id @param {Record<string, any>} params @param {string} english */
export const note = (id, params, english) => new Note(id, params, english);

/** `failure`, which also says what was done before it. */
export const after = (/** @type {Error} */ failure, /** @type {Note} */ done) =>
  Object.assign(failure, { also: done, message: `${done.message} ${failure.message}` });

/**
 * What a status or a reason says: a sentence, or a failure as the kit's panel. What the explorer itself
 * does not do is no fault; an error that a Failure was made of says why.
 * @param {string | Error} said
 */
export function statusOf(said) {
  if (typeof said === "string") return said;
  if (said instanceof Note && !(said instanceof Failure)) return shown(said);
  const { also } = /** @type {{ also?: Note }} */ (said);
  return { ...panelOf(said), ...(also ? { also: shown(also) } : {}) };
}

/** @param {Error} failure @returns {import("@endue-ai/ui").ErrorPanel} */
function panelOf(failure) {
  if (!(failure instanceof Failure)) return caught(failure);
  const { cause } = failure;
  if (cause === undefined) return { text: shown(failure), tone: "warning" };
  return cause instanceof Note
    ? { title: shown(failure), cause: shown(cause) }
    : caught(cause, shown(failure));
}

/** The English of a Note or a plain text, for a sentence an agent reads. */
export const plain = (/** @type {unknown} */ part) =>
  part instanceof Error ? part.message : String(part);
