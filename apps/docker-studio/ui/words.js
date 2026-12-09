// The app's words: ctx.messages, held here so that every module that draws a text calls `t`
// without being handed it. Nothing reads a text at import time: tables hold ids.

/** @typedef {import("@endue-ai/app-sdk").AppMessages} AppMessages */

/** @type {Pick<AppMessages, "t" | "language"> | null} */
let held = null;

/** The messages of the window now on screen. @param {Pick<AppMessages, "t" | "language"> | null} messages */
export function useMessages(messages) {
  held = messages;
}

/** Message `id` in the desk's language. @param {string} id @param {Record<string, string | number>} [params] */
export const t = (id, params) => (held ? held.t(id, params) : id);

/** The desk's language, for Intl. */
export const language = () => held?.language() ?? "en";
