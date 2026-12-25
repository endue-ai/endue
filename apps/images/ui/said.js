// The sentences and failures the page makes on its own thread. They are worded when they are read, so
// they follow a change of the desk's language. The decoding worker does not load this module: import
// maps, and so the kit, do not reach workers.
import { caught, worded } from "@endue-ai/ui";
import { t } from "./words.js";

/**
 * A sentence worded when it is read, so it follows the desk's language. `english` is the sentence
 * an agent or a log sees.
 */
export class Said {
  /**
   * @param {string} id
   * @param {Record<string, string | number>} [params]
   * @param {string} [english]
   */
  constructor(id, params = {}, english = "") {
    this.id = id;
    this.params = params;
    this.english = english;
  }
  toString() {
    return t(this.id, this.params);
  }
}

/**
 * A failure a person reads: `message` is English for an agent or a log; `id` and `params` are what the
 * page words in the desk's language, and `cause` the error it was made of, which says why.
 */
export class Coded extends Error {
  /** @param {string} english @param {string} id @param {Record<string, string | number>} [params] @param {unknown} [cause] */
  constructor(english, id, params = {}, cause = undefined) {
    super(worded(english, cause, "en").message, { cause });
    this.name = "Coded";
    this.id = id;
    this.params = params;
  }
  toString() {
    return t(this.id, this.params);
  }
}

/** Where the person's own doing ended, not a failure: the status line says it as a sentence. */
const REMARKS = new Set([
  "error.cancelled",
  "error.compareChanged",
  "error.sliceChanged",
  "error.walkBusy",
  "error.walkFirst",
  "error.walkLast",
]);

/**
 * What the status line shows: a sentence as it is, a failure as the panel that says why.
 * @param {unknown} words @returns {import("@endue-ai/ui").Status}
 */
export function statusOf(words) {
  if (!(words instanceof Error)) return String(words);
  if (!(words instanceof Coded)) return caught(words);
  const said = String(words);
  if (REMARKS.has(words.id)) return said;
  return words.cause === undefined ? { text: said } : caught(words.cause, said);
}
