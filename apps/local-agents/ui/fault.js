// A failure the app words itself. Its `text` is English, for the agents and the logs that read it;
// its `fault` (a code and its values) is what a page words in the person's language, with the
// message `fault.<code>`. What a program said is a plain text and is shown as it came.

import { t } from "./say.js";

/** @typedef {{ code: string, [name: string]: string | number }} Fault */

export class Failure extends Error {
  /** @param {string} code @param {string} text @param {Record<string, string | number>} [params] */
  constructor(code, text, params = {}) {
    super(text);
    this.name = "Failure";
    /** @type {Fault} */
    this.fault = { code, ...params };
  }
}

/** The fault an error carries, if the app worded it. @param {unknown} error @returns {Fault | undefined} */
export const faultOf = (error) =>
  /** @type {{ fault?: Fault } | undefined} */ (error)?.fault ?? undefined;

/** What a page says of a failure: the fault in words, else the text as it came. @param {string} text @param {Fault} [fault] */
export const wording = (text, fault) => (fault ? t(`fault.${fault.code}`, fault) : text);

/** What to say of a thrown error. @param {unknown} error */
export const explain = (error) =>
  wording(error instanceof Error ? error.message : String(error), faultOf(error));
