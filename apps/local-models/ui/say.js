// The window's words: ctx.messages, held here so that every view and module reads its texts from
// one place (the live and measure parts take it as an argument and keep doing so). Before the desk
// gives it, an id says itself, so a test that wants English loads it first (tests/english.ts).
import { caught, worded } from "@endue-ai/ui";

/** @typedef {import("./live/words.js").Messages} Messages */

/** @type {Messages | null} */
let held = null;

/** @param {Messages} messages */
export function useMessages(messages) {
  held = messages;
}

/** @param {string} id @param {Record<string, string | number>} [params] */
export const t = (id, params) => held?.t(id, params) ?? id;

/** The desk's language, for Intl. */
export const language = () => held?.language() ?? "en";

/** Hear a change of the desk's language. @param {() => void} fn */
export const onLanguage = (fn) => held?.onChange(fn) ?? (() => {});

/** @param {number} n @param {Intl.NumberFormatOptions} [options] */
export const number = (n, options) => n.toLocaleString(language(), options);

/** @param {number} at a time @param {Intl.DateTimeFormatOptions} [options] */
export const dateOf = (at, options) => new Date(at).toLocaleDateString(language(), options);

/** @param {number} at a time */
export const dateTimeOf = (at) => new Date(at).toLocaleString(language());

/**
 * An error whose words are shown to the person in their language (`id` of the catalog, with its
 * `params`), while its message stays English for the logs and for agents. `cause` is the system's or
 * a server's own error, where the words only say what happened: it says why.
 */
export class Said extends Error {
  /** @param {string} id @param {Record<string, string | number>} params @param {string} english @param {unknown} [cause] */
  constructor(id, params, english, cause) {
    super(english, cause === undefined ? undefined : { cause });
    this.id = id;
    this.params = params;
  }
}

/** What an error says, in the person's language when its words are ours. @param {unknown} e */
export function said(e) {
  if (e instanceof Said)
    return e.cause === undefined ? t(e.id, e.params) : worded(t(e.id, e.params), e.cause).message;
  return e instanceof Error ? e.message : String(e);
}

/**
 * An error as the desk's panel shows it: one of ours says it all in its sentence; any other under
 * `title`, by its kind, with its own words behind Details.
 * @param {string} title @param {unknown} error
 * @returns {import("@endue-ai/ui").ErrorPanel}
 */
export function failed(title, error) {
  if (!(error instanceof Said)) return caught(error, title);
  return error.cause === undefined
    ? { text: said(error) }
    : caught(error.cause, t(error.id, error.params));
}

/** The same as one text, for a toast: what happened, then why. @param {string} title @param {unknown} error */
export const failedText = (title, error) =>
  worded(title, error instanceof Said ? said(error) : error).message;

/**
 * A failure kept as data, in a list that outlives the page or beside the engine it ended: its message,
 * and what `thrown` needs to make the same error of it again.
 * @typedef {{
 *   error?: string,
 *   errorId?: string,
 *   errorParams?: Record<string, string | number>,
 *   errorCause?: unknown,
 * }} Kept
 */

/** @param {unknown} e @returns {Required<Pick<Kept, "error">> & Kept} */
export function kept(e) {
  const error = e instanceof Error ? e.message : String(e);
  /** What of an error survives being written down. @param {unknown} it */
  const plain = (it) => {
    const { code, status, message } = /** @type {Record<string, unknown>} */ (Object(it));
    return { code, status, message };
  };
  if (e instanceof Said)
    return {
      error,
      errorId: e.id,
      errorParams: e.params,
      errorCause: e.cause === undefined ? undefined : plain(e.cause),
    };
  return { error, errorId: undefined, errorParams: undefined, errorCause: plain(e) };
}

/** @param {Kept} it */
export function thrown({ error = "", errorId, errorParams = {}, errorCause }) {
  if (errorId) return new Said(errorId, errorParams, error, errorCause);
  const { code, status } = /** @type {Record<string, unknown>} */ (Object(errorCause));
  return Object.assign(
    new Error(error),
    code === undefined ? {} : { code },
    status === undefined ? {} : { status },
  );
}

/** What ended an answer, as `failed` shows it. @param {{ error?: string, errorCode?: string }} node */
export const stopOf = ({ error = "", errorCode }) =>
  errorCode === undefined
    ? { text: error }
    : { title: t("message.failed"), error: { code: errorCode, message: error } };

const MARK = "\uE000";

/**
 * A message with elements in the middle of it: "{name} on {server}" with the name in bold. Each
 * element goes where its `{name}` stands, so every language puts it where its sentence wants it.
 * @param {string} id @param {Record<string, string | number>} params @param {Record<string, Node>} nodes
 * @returns {(string | Node)[]}
 */
export function weave(id, params, nodes) {
  const names = Object.keys(nodes);
  const marks = Object.fromEntries(names.map((name, i) => [name, `${MARK}${i}${MARK}`]));
  return t(id, { ...params, ...marks })
    .split(new RegExp(`${MARK}(\\d+)${MARK}`))
    .map((part, i) => (i % 2 ? nodes[names[Number(part)]] : part));
}

/**
 * Keep the state's `language` the desk's: every view that listens to the state draws again with the
 * new words. @param {{ set(patch: { language: string }): void }} S @param {() => void} [then]
 */
export function followLanguage(S, then) {
  S.set({ language: language() });
  return onLanguage(() => {
    S.set({ language: language() });
    then?.();
  });
}
