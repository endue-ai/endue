// The page's words: markup carries ids (data-t for text, data-label for aria-label, data-example for
// a placeholder), filled at the start and again whenever the language changes. A Failure is an Error
// that keeps its English message for agents and carries the code and values the person's language
// words where it is shown; a note is the same for a session's state line.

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
 * page words in the person's language.
 * @param {string} id
 * @param {Record<string, string | number>} params
 * @param {string} detail
 */
export const note = (id, params, detail) => ({ id, params, detail });

/**
 * What the person reads of anything thrown or noted.
 * @param {Say} t
 * @param {unknown} error
 */
export const wording = (t, error) =>
  error instanceof Failure
    ? t(error.id, error.params)
    : error instanceof Error
      ? error.message
      : String(error);
