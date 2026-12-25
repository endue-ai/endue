// The page's own words: every element that names its message, and the window's title. `data-t` is an
// element's text, `data-label` its aria-label, `data-tip` its title and `data-example` its placeholder.

/**
 * Give every element of `root` that names a message its words.
 * @param {ParentNode} root @param {(id: string) => string} t
 */
export function label(root, t) {
  const each = (
    /** @type {string} */ name,
    /** @type {(el: HTMLElement, text: string) => void} */ set,
  ) => {
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (
      root.querySelectorAll(`[data-${name}]`)
    ))
      set(el, t(el.dataset[name] ?? ""));
  };
  each("t", (el, text) => {
    el.textContent = text;
  });
  each("label", (el, text) => el.setAttribute("aria-label", text));
  each("tip", (el, text) => el.setAttribute("title", text));
  each("example", (el, text) => el.setAttribute("placeholder", text));
}

/** @param {Document} doc @param {(id: string) => string} t */
export function fill(doc, t) {
  label(doc, t);
  doc.title = t("title");
}
