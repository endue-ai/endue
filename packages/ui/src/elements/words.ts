// The elements' own words (DS-25): what an element says when the app gives no words of its own, in
// the page's language (`<html lang>`, which @endue-ai/app-sdk sets to the desk's), English otherwise.
import en from "./words-en.json";
import ko from "./words-ko.json";

const WORDS: Record<string, typeof en> = { en, ko };

export type UiWord = keyof typeof en;

/** `key` in the language of the nearest `[lang]` around `node`, or of the page. */
export function uiWord(node: Element, key: UiWord): string {
  // Some hosts (and the elements' own test DOM) lack closest or a document: English then.
  const near = typeof node.closest === "function" ? node.closest("[lang]") : null;
  const lang = near?.getAttribute("lang") ?? node.ownerDocument?.documentElement?.lang;
  const base = (lang ?? "").toLowerCase().split("-")[0] ?? "en";
  return (WORDS[base] ?? en)[key];
}
