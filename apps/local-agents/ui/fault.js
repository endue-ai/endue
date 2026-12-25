// A failure the app words itself. Its `text` is English, for the agents and the logs that read it;
// its `fault` (a code and its values) is what a page words in the person's language, with the
// message `fault.<code>`; its `said` is why, as the system or a program told it. What a program
// said by itself is a plain text. On the page each is the kit's error panel (docs/design/errors.md).

import { caught, errorPanel, reported, worded } from "@endue-ai/ui";
import { language, t } from "./say.js";

/** @typedef {{ code: string, said?: string, [name: string]: string | number | undefined }} Fault */
/** @typedef {import("@endue-ai/ui").ErrorPanel} ErrorPanel */

/** What waits on the person's yes, and what cannot be done just now: neither is broken. */
const DENIED = ["notAllowed", "notAllowedAny", "nativeDeclined"];
const NOT_NOW = [
  ...["unsupported", "notOnPath", "notInstalled", "noAgent", "noneInstalled", "noneToCompare"],
  ...["stillAnswering", "compareRunning", "paletteOff", "selectCard", "stopped", "closed"],
  ...["tookLonger", "nativeUnavailable", "nativeChanged", "nativeSource", "nativeNone"],
];
/** @returns {Pick<ErrorPanel, "tone" | "icon">} */
const look = (/** @type {string} */ code) =>
  DENIED.includes(code)
    ? { tone: "attention", icon: "lock" }
    : NOT_NOW.includes(code)
      ? { tone: "warning" }
      : {};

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

const wordsOf = (/** @type {Fault} */ { code, said: _, ...values }) =>
  t(`fault.${code}`, /** @type {Record<string, string | number>} */ (values));

/** What a page says of a failure in one text: the fault in words and why, else the text as it came. @param {string} text @param {Fault} [fault] */
export const wording = (text, fault) =>
  !fault
    ? text
    : fault.said
      ? worded(wordsOf(fault), fault.said, language()).message
      : wordsOf(fault);

/** A failure as the kit's panel. @param {string} text @param {Fault} [fault] @returns {ErrorPanel} */
export function panelOf(text, fault) {
  if (!fault) return reported(text);
  if (fault.said) return { ...reported(fault.said, wordsOf(fault)), ...look(fault.code) };
  return { text: wordsOf(fault), ...look(fault.code) };
}

/** A thrown error on the status line. @param {unknown} error */
export function explain(error) {
  const fault = faultOf(error);
  return fault ? panelOf("", fault) : caught(error);
}

/** A failure in one line where its run, its card or its program is shown. @param {Document} doc @param {string} text @param {Fault} [fault] */
export const problem = (doc, text, fault) =>
  errorPanel(doc, { ...panelOf(text, fault), look: "compact" });
