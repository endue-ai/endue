// The page's words: markup carries ids (data-t for text), filled at the start and again whenever the
// language changes; what main.js draws takes `t` (ctx.messages.t) where it draws.

/** @typedef {(id: string, params?: Record<string, string | number>) => string} Say */

/**
 * @param {Document} doc
 * @param {Say} t
 */
export function label(doc, t) {
  for (const el of doc.querySelectorAll("[data-t]"))
    el.textContent = t(el.getAttribute("data-t") ?? "");
  doc.title = t("title");
}
