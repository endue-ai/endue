// The shell's own words in the desk's language. The shell starts in the computer's language and
// switches once desk.language is read (ADR 0250), and the person may choose another one in Settings
// at any time (ADR 0458): a word a part put in the page only when it mounted would stay in the first
// language. A part sets such words through `inLanguage`, which sets them again on every change.
import { attr } from "./dom";
import type { DeskState, Store } from "./state";

/**
 * Run `apply` now and again whenever the desk's language changes: it sets the words of a part in
 * the language the store has. Returns a function that stops.
 */
export function inLanguage(ctx: { store: Store }, apply: (lang: DeskState["lang"]) => void) {
  apply(ctx.store.get().lang);
  return ctx.store.watch((s) => s.lang, apply);
}

/**
 * `el`'s label in the desk's language, read again on every change of it: its `aria-label` and, when
 * `title` is set, its hover title too.
 */
export function labelled(
  ctx: { store: Store },
  el: Element,
  label: () => string,
  { title = false } = {},
): () => void {
  return inLanguage(ctx, () => {
    const text = label();
    attr(el, "aria-label", text);
    if (title) attr(el, "title", text);
  });
}
