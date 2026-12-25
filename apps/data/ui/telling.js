// What the page shows, and the desk is told, of what went wrong: the sentence and why. It imports the
// kit, so only the page's modules may read it: words.js is read by the worker too, which has no
// import map.
import { caught, worded } from "@endue-ai/ui";
import { Problem } from "./said.js";
import { language, wording } from "./words.js";

/** @typedef {import("./said.js").Said} Said */

/** What Data does not do, or not with this file or value: a limit, not a failure. */
const LIMIT =
  /^(?:edit\.|readOnly\.|save\.(?:large|exact)$|read\.exact$|validate\.(?:format|palette|exact)$)/;
/** What waits for the person first. */
const FIRST = /^(?:edit\.(?:none|reveal)|validate\.none)$/;
/** What did not go through, said without an error. */
const LOST = "wake.lost";
/** What the person stopped or did not choose: a sentence. */
const STOPPED = /^(?:status\.cancelled|save\.not)$/;

/**
 * What the status line shows of `what`.
 * @param {string | Error | Said} what
 * @returns {import("@endue-ai/ui").Status}
 */
export function statusOf(what) {
  const text = wording(what);
  const { id = "" } = what instanceof Problem ? what.said : /** @type {Said} */ (what);
  if (FIRST.test(id)) return { text, tone: "attention" };
  if (LIMIT.test(id)) return { text, tone: "warning" };
  if (id === LOST) return { text };
  if (!(what instanceof Error) || STOPPED.test(id)) return text;
  if (!(what instanceof Problem)) return caught(what);
  return what.cause === undefined ? { text } : caught(what.cause, text);
}

/**
 * The error that ends one of the desk's requests, whose words its notice shows: what happened, then why.
 * @param {unknown} error
 */
export const thrown = (error) =>
  error instanceof Problem ? worded(wording(error), error.cause, language()) : error;
