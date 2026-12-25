// The app's words: ctx.messages, held here so the models (cards, the Home, Studio) and the views say
// what they say in the desk's language without being handed `t` at every call. main.js gives it at
// the start; the tests give it the English catalog.

/**
 * @typedef {{
 *   t(id: string, params?: Record<string, string | number>): string,
 *   language(): string,
 * }} Messages
 */

/** @type {Messages | undefined} */
let current;

/** @param {Messages} messages */
export function useMessages(messages) {
  current = messages;
}

/** A message in the desk's language, else English, else its id. @param {string} id @param {Record<string, string | number>} [params] */
export const t = (id, params) => current?.t(id, params) ?? id;

/** The desk's language, for Intl. */
export const language = () => current?.language() ?? "en";

/** An error as a person reads it: one that names a message in the desk's language, else as it came. */
export const wording = (/** @type {unknown} */ error) => {
  const id = /** @type {{ said?: string }} */ (error)?.said;
  return id ? t(id) : error instanceof Error ? error.message : String(error);
};

/** Items in a row, joined as the language joins them. @param {string[]} items */
export const list = (items) => items.join(t("list.join"));

/**
 * Run each of `redraws` when the desk's language changes.
 * @param {{ onChange(listener: () => void): () => void }} messages
 * @param {...(() => void)} redraws
 */
export function follow(messages, ...redraws) {
  return messages.onChange(() => {
    for (const redraw of redraws) redraw();
  });
}
