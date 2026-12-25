// The page's own words: every element that names its message (data-t its text, data-label its
// aria-label, data-title its tooltip, data-example its placeholder) is filled in the desk's language.
import { t } from "./words.js";

const FILL = /** @type {const} */ ([
  ["t", (/** @type {HTMLElement} */ el, /** @type {string} */ text) => (el.textContent = text)],
  ["label", (el, text) => el.setAttribute("aria-label", text)],
  ["title", (el, text) => el.setAttribute("title", text)],
  ["example", (el, text) => el.setAttribute("placeholder", text)],
]);

/** @param {Document} doc */
export function label(doc) {
  for (const [name, set] of FILL)
    for (const el of doc.querySelectorAll(`[data-${name}]`))
      set(/** @type {HTMLElement} */ (el), t(/** @type {HTMLElement} */ (el).dataset[name] ?? ""));
  doc.title = t("title");
}
