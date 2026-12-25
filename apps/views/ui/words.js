// The page's words. An element drawn with words keeps the id (and values) they came from, so the
// page can word it again in place when the language changes, keeping what was typed. A component's
// state line carries its id too (`say`), beside the English `message` an agent or a test reads.

/** @typedef {(id: string, params?: Record<string, string | number>) => string} Say */
/** @typedef {Record<string, string | number>} Params */

const ATTRIBUTES = /** @type {const} */ ({
  text: [
    "data-say",
    (/** @type {Element} */ el, /** @type {string} */ words) => {
      el.textContent = words;
    },
  ],
  label: [
    "data-say-label",
    (/** @type {Element} */ el, /** @type {string} */ words) =>
      el.setAttribute("aria-label", words),
  ],
  example: [
    "data-say-example",
    (/** @type {Element} */ el, /** @type {string} */ words) =>
      el.setAttribute("placeholder", words),
  ],
});

/**
 * Word an element: its text, or its aria-label or placeholder.
 * @param {Element} el
 * @param {Say} t
 * @param {string} id
 * @param {Params} [params]
 * @param {keyof typeof ATTRIBUTES} [as]
 */
export function word(el, t, id, params, as = "text") {
  const [name, set] = ATTRIBUTES[as];
  el.setAttribute(name, id);
  if (params) el.setAttribute("data-params", JSON.stringify(params));
  set(el, t(id, params));
}

/**
 * Word again everything under `root` that was worded with `word`.
 * @param {ParentNode} root
 * @param {Say} t
 */
export function speak(root, t) {
  for (const [name, set] of Object.values(ATTRIBUTES))
    for (const el of root.querySelectorAll(`[${name}]`)) {
      const raw = el.getAttribute("data-params");
      set(el, t(el.getAttribute(name) ?? "", raw ? JSON.parse(raw) : undefined));
    }
}

/**
 * What a component's state line says: its id in the person's language, else its message.
 * @param {{ message: string, say?: { id: string, params?: Params } }} model
 * @param {Say} t
 */
export const stateLine = (model, t) =>
  model.say ? t(model.say.id, model.say.params) : model.message;
