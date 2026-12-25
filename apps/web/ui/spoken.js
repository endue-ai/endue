// Elements that speak the desk's language: each keeps its words, so a change of language rewords it
// where it is, and the focus, the selection and the scroll stay.

import { showError } from "@endue-ai/ui";

/** @type {WeakMap<Element, () => void>} */
const spoken = new WeakMap();

/** Have `el` say `words`, in each language the desk changes to. @param {Element} el @param {() => string} words */
export function speak(el, words) {
  const say = () => {
    const text = words();
    if (text !== el.textContent) el.textContent = text;
  };
  spoken.set(el, say);
  say();
}

/**
 * Have `el` say a failure, or nothing, in the same way.
 * @param {HTMLElement} el @param {() => import("@endue-ai/ui").ErrorPanel | null} failure
 */
export function speakFailure(el, failure) {
  const say = () => showError(el, failure());
  spoken.set(el, say);
  say();
}

/** Word again what `root` holds. @param {ParentNode} root */
export function respeak(root, selector = "*") {
  for (const el of root.querySelectorAll(selector)) spoken.get(el)?.();
}
