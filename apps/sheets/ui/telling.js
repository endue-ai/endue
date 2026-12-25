// What the status line shows, and the desk is told, when something did not go as asked: a failure over
// why, what Sheets does not do with this file, or what the person stopped.
import { caught, worded } from "@endue-ai/ui";

/** @typedef {import("@endue-ai/app-sdk").AppMessages} Messages */

/** What Sheets does not do with this file: not a failure. */
export const limit = (/** @type {string} */ text) =>
  /** @type {const} */ ({ text, tone: "warning" });

/** An error that says such a limit. */
export const limited = (/** @type {string} */ text) => Object.assign(new Error(text), { limit: 1 });

/** An error that says what is so, or what the person stopped: a sentence, not a failure. */
export const remark = (/** @type {string} */ text) =>
  Object.assign(new Error(text), { name: "AbortError" });

/** What was caught, in the status line. @returns {import("@endue-ai/ui").Status} */
export function statusOf(/** @type {unknown} */ error) {
  const {
    name,
    message = "",
    limit: limits,
  } = /** @type {{ name?: string, message?: string, limit?: number }} */ (error ?? {});
  if (name === "AbortError") return message;
  return limits ? limit(message) : caught(error);
}

/**
 * The error that ends a request: `said`, then why, in the desk's language.
 * @param {Messages} messages @param {string} said @param {unknown} error
 */
export const over = ({ language }, said, error) => worded(said, error, language());
