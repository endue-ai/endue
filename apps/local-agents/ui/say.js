// The app's words in the desk's language: ctx.messages, held here so that the views, the model
// and the controller word what they show where they show it. Tables built as the page loads hold
// ids and ask for the text when they draw.

/** @typedef {import("@endue-ai/app-sdk").AppMessages} Messages */

/** @type {Messages | undefined} */
let messages;

/** Use these messages from now on (the window's, or a test's). @param {Messages} next */
export function useMessages(next) {
  messages = next;
}

/** Message `id` with its parameters; the id itself where there are no messages. */
export const t = (
  /** @type {string} */ id,
  /** @type {Record<string, string | number> | undefined} */ params,
) => messages?.t(id, params) ?? id;

/** The language in force: "en", "ko", "ja", "zh", "fr" or "de". */
export const language = () => messages?.language() ?? "en";

/** Hear a change of language. @param {() => void} fn */
export const onLanguage = (fn) => messages?.onChange(fn);

/** A number as the language writes it. @param {number} value @param {Intl.NumberFormatOptions} [options] */
export const number = (value, options) => new Intl.NumberFormat(language(), options).format(value);
