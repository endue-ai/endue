// The elements' own words (DS-25): what an element says when the app gives no words of its own, in
// the page's language (`<html lang>`, which @endue-ai/app-sdk sets to the desk's), English otherwise.
// An element that follows the language draws again when `<html lang>` changes.
import * as catalogs from "./catalogs";

const WORDS: Record<string, typeof catalogs.en> = catalogs;

export type UiWord = keyof typeof catalogs.en;

/** `key` in the language of the nearest `[lang]` around `node`, or of the page. */
export function uiWord(node: Element, key: UiWord): string {
  return (WORDS[base(uiLanguage(node))] ?? catalogs.en)[key];
}

const base = (lang: string) => lang.toLowerCase().split("-")[0] as string;

/** The language of the nearest `[lang]` around `node`, or of the page; "" when none is said. */
function uiLanguage(node: Element): string {
  // Some hosts (and the elements' own test DOM) lack closest or a document: English then.
  const near = typeof node.closest === "function" ? node.closest("[lang]") : null;
  return near?.getAttribute("lang") ?? node.ownerDocument?.documentElement?.lang ?? "";
}

/** The locale of the dates and numbers beside the words: the system's where it speaks the language. */
export function uiLocale(node: Element): string | undefined {
  const lang = uiLanguage(node);
  const system = typeof navigator === "undefined" ? "" : (navigator.language ?? "");
  return base(lang) in WORDS && base(lang) !== base(system) ? lang : undefined;
}

/** The elements that follow the language, held weakly: one that is gone is dropped. */
const followers = new Set<WeakRef<Element>>();
const redraws = new WeakMap<Element, () => void>();
let watching = false;

/** Call `redraw` whenever `<html lang>` changes, for as long as `node` lives. */
export function followLanguage(node: Element, redraw: () => void): void {
  redraws.set(node, redraw);
  followers.add(new WeakRef(node));
  const root = node.ownerDocument?.documentElement;
  if (watching || !root || typeof MutationObserver === "undefined") return;
  watching = true;
  new MutationObserver(() => {
    for (const ref of followers) {
      const follower = ref.deref();
      if (follower) redraws.get(follower)?.();
      else followers.delete(ref);
    }
  }).observe(root, { attributes: true, attributeFilter: ["lang"] });
}
