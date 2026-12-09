// The page's words: markup carries ids (data-t for text, data-label for aria-label, data-tip for a
// title with its key, data-example for a placeholder), filled at the start and again whenever the
// language changes. A Failure is an Error that keeps its English message for agents and carries the
// code and values the person's language words where it is shown.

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
  for (const el of doc.querySelectorAll("[data-tip]")) {
    const name = t(el.getAttribute("data-tip") ?? "");
    const key = el.getAttribute("data-key");
    el.setAttribute("title", key ? t("tip", { name, key }) : name);
  }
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
    this.id = code;
    this.params = params;
  }
}

/**
 * What the person reads of anything thrown.
 * @param {Say} t
 * @param {unknown} error
 */
export const wording = (t, error) =>
  error instanceof Failure
    ? t(`error.${error.id}`, error.params)
    : error instanceof Error
      ? error.message
      : String(error);
