// The static words of a page: `data-t` names the message of an element's text, `data-label` of its
// aria-label and `data-example` of its placeholder. Called again when the language changes.

/**
 * @param {ParentNode} root
 * @param {(id: string) => string} t
 */
export function labelAll(root, t) {
  const each = (/** @type {string} */ name, /** @type {(n: Element, w: string) => void} */ set) => {
    for (const node of root.querySelectorAll(`[data-${name}]`))
      set(node, t(node.getAttribute(`data-${name}`) ?? ""));
  };
  each("t", (node, words) => {
    node.textContent = words;
  });
  each("label", (node, words) => node.setAttribute("aria-label", words));
  each("example", (node, words) => node.setAttribute("placeholder", words));
}

/**
 * Elements whose words `labelAll` fills: `section(id)` is a fieldset with its legend.
 * @param {Document} doc
 */
export function elements(doc) {
  /** @param {string} tag @param {Record<string, string>} [attrs] @param {string} [text] */
  const el = (tag, attrs = {}, text) => {
    const node = doc.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  /** @param {string} id the message of the legend */
  const section = (id) => {
    const box = el("fieldset", { class: "build-step" });
    box.append(el("legend", { "data-t": id }));
    return box;
  };
  return { el, section };
}
