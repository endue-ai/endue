// What a send's tests, checks and scripts say on the page. Results hold English for agents; what
// the studio worded itself also has the message's id and parameters (`said`), put into the page's
// language where it is drawn.

import { t } from "./words.js";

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
