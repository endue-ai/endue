// The page's words: markup carries ids (data-label for an aria-label), filled at the start and again
// whenever the language changes. Everything the code draws takes `t` (ctx.messages.t) where it draws.

/**
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 * @typedef {import("./types.js").Status} Status
 */

/**
 * @param {Document} doc
 * @param {Say} t
 */
export function label(doc, t) {
  for (const el of doc.querySelectorAll("[data-label]"))
    el.setAttribute("aria-label", t(el.getAttribute("data-label") ?? ""));
  doc.title = t("title");
}

/** Says on the status line what it does not say already. @param {(said: Status) => void} status */
export function createSay(status) {
  /** @type {Status} */
  let last = "";
  return (/** @type {Status} */ said) => {
    if (said === last) return;
    last = said;
    status(said);
  };
}
