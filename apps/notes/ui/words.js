// The page's own words: every element that names its message, and the window's title. `data-t` is an
// element's text, `data-label` its aria-label, `data-example` its placeholder.

/** @param {Document} doc @param {(id: string) => string} t */
export function fill(doc, t) {
  const each = (
    /** @type {string} */ name,
    /** @type {(el: HTMLElement, text: string) => void} */ set,
  ) => {
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (
      doc.querySelectorAll(`[data-${name}]`)
    ))
      set(el, t(el.dataset[name] ?? ""));
  };
  each("t", (el, text) => {
    el.textContent = text;
  });
  each("label", (el, text) => el.setAttribute("aria-label", text));
  each("example", (el, text) => el.setAttribute("placeholder", text));
  doc.title = t("title");
}
