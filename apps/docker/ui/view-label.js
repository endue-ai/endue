// The page's own words: every text of index.html names its message in a data attribute (data-t the
// text, data-label the aria-label, data-title the title, data-placeholder the placeholder), and is
// filled here when the page starts and again when the desk's language changes.

import { t } from "./words.js";

/** @param {Document} doc */
export function label(doc) {
  /** @param {string} name @param {(el: HTMLElement, words: string) => void} set */
  const each = (name, set) => {
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (
      doc.querySelectorAll(`[data-${name}]`)
    ))
      set(el, t(el.dataset[name] ?? ""));
  };
  each("t", (el, words) => {
    el.textContent = words;
  });
  each("label", (el, words) => el.setAttribute("aria-label", words));
  each("title", (el, words) => el.setAttribute("title", words));
  each("placeholder", (el, words) => el.setAttribute("placeholder", words));
}
