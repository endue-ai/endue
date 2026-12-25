// What a send's tests, checks and scripts say on the page. Results hold English for agents; what
// the studio worded itself also has the message's id and parameters (`said`), put into the page's
// language where it is drawn. An error another one was made of keeps it as its `cause`, which says why.

import { caught, reported, worded } from "@endue-ai/ui";
import { language, t } from "./words.js";

/**
 * A message and its parameters; one can be a message itself, and one that is undefined reads as
 * "nothing".
 * @typedef {{ id: string, params?: Record<string, string | number | undefined | Said> }} Said
 */

/** @param {Said} said @returns {string} */
export function saidText({ id, params = {} }) {
  const words = Object.entries(params).map(([name, value]) => [
    name,
    typeof value === "object" ? saidText(value) : (value ?? t("assert.nothing")),
  ]);
  return t(id, Object.fromEntries(words));
}

/** What went wrong in the page's language, and why when another error was behind it. @param {{ error?: string, said?: Said, cause?: unknown }} it */
export const reasonOf = ({ error, said, cause }) =>
  said ? worded(saidText(said), cause, language()).message : (error ?? "");

/** A sentence for a toast, then why: the studio's own words, or the error's. @param {string} sentence @param {any} error */
export const failedText = (sentence, error) =>
  worded(sentence, error?.said ? reasonOf(error) : error, language()).message;

/**
 * The panel that stands where an answer would, under `title`: the studio's own words, those of the
 * error behind them, or what curl or the brain said.
 * @param {{ error?: string, said?: Said, cause?: unknown }} it @param {string} [title]
 * @returns {import("@endue-ai/ui").ErrorPanel}
 */
export function panelOf({ error, said, cause }, title) {
  if (!said) return reported(error ?? "", title);
  if (cause !== undefined) return caught(cause, saidText(said));
  return title ? { title, cause: saidText(said) } : { text: saidText(said) };
}
