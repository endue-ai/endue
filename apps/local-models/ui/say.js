// The window's words: ctx.messages, held here so that every view and module reads its texts from
// one place (the live and measure parts take it as an argument and keep doing so). Before the desk
// gives it, an id says itself, so a test that wants English loads it first (tests/english.ts).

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
 * `params`), while its message stays English for the logs and for agents.
 */
export class Said extends Error {
  /** @param {string} id @param {Record<string, string | number>} params @param {string} english */
  constructor(id, params, english) {
    super(english);
    this.id = id;
    this.params = params;
  }
}

/** What an error says, in the person's language when its words are ours. @param {unknown} e */
export function said(e) {
  if (e instanceof Said) return t(e.id, e.params);
  return e instanceof Error ? e.message : String(e);
}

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
