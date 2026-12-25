// The page's words: markup carries ids (data-t for text, data-label for aria-label, data-tip for a
// title with its key, data-example for a placeholder), filled at the start and again whenever the
// language changes. A Failure is an Error that keeps its English message for agents and carries the
// code and values the person's language words where it is shown; the error it was made of says why.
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
  for (const el of doc.querySelectorAll("[data-tip]"))
    el.setAttribute(
      "title",
      t("tip", {
        name: t(el.getAttribute("data-tip") ?? ""),
        key: el.getAttribute("data-key") ?? "",
      }),
    );
  doc.title = t("title");
}

export class Failure extends Error {
  /**
   * @param {string} code the id `error.<code>` words it
   * @param {Record<string, string | number>} params
   * @param {string} message the same in English, for the agent that reads it
   * @param {unknown} [cause] the bridge's error
   */
  constructor(code, params, message, cause) {
    super(cause === undefined ? message : worded(message, cause, "en").message, { cause });
    this.id = code;
    this.params = params;
  }
}

/**
 * What the status line shows of anything thrown. What the calendar itself does not do is no fault.
 * @param {Say} t @param {unknown} error @returns {import("@endue-ai/ui").ErrorPanel}
 */
export function failure(t, error) {
  if (!(error instanceof Failure)) return caught(error);
  const said = t(`error.${error.id}`, error.params);
  return error.cause === undefined ? { text: said, tone: "warning" } : caught(error.cause, said);
}
