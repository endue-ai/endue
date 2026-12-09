// Elements that speak the desk's language: each keeps its words, so a change of language rewords it
// where it is, and the focus, the selection and the scroll stay.

/** @type {WeakMap<Element, () => string>} */
const spoken = new WeakMap();

/** Have `el` say `words`, in each language the desk changes to. @param {Element} el @param {() => string} words */
export function speak(el, words) {
  spoken.set(el, words);
  el.textContent = words();
}

/** Word again what `root` holds. @param {ParentNode} root */
export function respeak(root, selector = "*") {
  for (const el of root.querySelectorAll(selector)) {
    const text = spoken.get(el)?.();
    if (text !== undefined && text !== el.textContent) el.textContent = text;
  }
}
