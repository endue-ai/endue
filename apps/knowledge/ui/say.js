// The desk's words for this page: ctx.messages, held where every module of the page can reach it.
// Before main.js gives it, a text is its id.

/** @type {import("@endue-ai/app-sdk").AppMessages | undefined} */
let messages;

/** @param {import("@endue-ai/app-sdk").AppMessages} given */
export const useMessages = (given) => {
  messages = given;
};

/** @type {(id: string, params?: Record<string, string | number>) => string} */
export const t = (id, params) => (messages ? messages.t(id, params) : id);

export const language = () => messages?.language() ?? "en";

/** Fill the page's own words: text (`data-t`), `aria-label` (`data-label`), `placeholder` (`data-placeholder`). @param {Document} doc */
export function label(doc) {
  const each = (
    /** @type {string} */ name,
    /** @type {(el: HTMLElement, text: string) => void} */ set,
  ) => {
    for (const el of doc.querySelectorAll(`[data-${name}]`))
      set(/** @type {HTMLElement} */ (el), t(/** @type {HTMLElement} */ (el).dataset[name] ?? ""));
  };
  each("t", (el, text) => {
    el.textContent = text;
  });
  each("label", (el, text) => el.setAttribute("aria-label", text));
  each("placeholder", (el, text) => el.setAttribute("placeholder", text));
  doc.title = t("title");
  doc.documentElement.lang = language();
}
