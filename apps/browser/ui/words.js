// The page's words: markup carries ids (data-t for text, data-label for aria-label, data-example for
// a placeholder), filled at the start and again whenever the language changes.

/** @typedef {(id: string, params?: Record<string, string | number>) => string} Say */

/**
 * @param {Document} doc
 * @param {Say} t
 * @param {string} [title] the id of the document's title
 */
export function label(doc, t, title = "title") {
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
  each("title", (el, words) => el.setAttribute("title", words));
  each("example", (el, words) => el.setAttribute("placeholder", words));
  doc.title = t(title);
}
