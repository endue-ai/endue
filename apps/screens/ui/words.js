// The page's words: markup carries ids (data-t for text, data-label for aria-label, data-example for
// a placeholder), filled at the start and again whenever the language changes. A Failure is an Error
// that keeps its English message for agents and carries the code and values the person's language
// words where it is shown; a note is the same for a session's state line.

import { caught, worded } from "@endue-ai/ui";

/** @typedef {(id: string, params?: Record<string, string | number>) => string} Say */

/**
 * @param {Document} doc
 * @param {Say} t
 */
export function label(doc, t) {
  const each = (
    /** @type {string} */ name,
    /** @type {(el: Element, words: string) => void} */ set,
  ) => {
    for (const el of doc.querySelectorAll(`[data-${name}]`))
      set(el, t(el.getAttribute(`data-${name}`) ?? ""));
  };
  each("t", (el, words) => {
    el.textContent = words;
  });
  each("label", (el, words) => el.setAttribute("aria-label", words));
  each("example", (el, words) => el.setAttribute("placeholder", words));
  doc.title = t("title");
}

export class Failure extends Error {
  /**
   * @param {string} code the id `error.<code>` words it
   * @param {Record<string, string | number>} params
   * @param {string} message the same in English, for the agent that reads it
   */
  constructor(code, params, message) {
    super(message);
    this.id = `error.${code}`;
    this.params = params;
  }
}

/**
 * A line of the state: the English `detail` that tests and agents read, and the id and values the
 * page words in the person's language. `error` is why, for a session that failed.
 * @param {string} id
 * @param {Record<string, string | number>} params
 * @param {string} detail
 * @param {unknown} [error]
 */
export const note = (id, params, detail, error) => ({
  id,
  params,
  detail: worded(detail, error, "en").message,
  ...(error === undefined ? {} : { error }),
});

/** What Screen Sharing does not do, where the rest are failures. */
const LIMITS = new Set(["error.tooMany", "state.clearText"]);

/**
 * What the status line shows of anything thrown, or of how a session ended.
 * @param {Say} t
 * @param {unknown} what
 * @returns {import("@endue-ai/ui").Status}
 */
export function statusOf(t, what) {
  const { id, params, error } =
    /** @type {{ id?: string, params?: Record<string, string>, error?: unknown }} */ (what ?? {});
  if (!id) return caught(what);
  const text = t(id, params);
  if (id === "state.disconnected") return text;
  if (error !== undefined) return caught(error, text);
  return LIMITS.has(id) ? { text, tone: "warning" } : { text };
}
