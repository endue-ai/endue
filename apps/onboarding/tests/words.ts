// The first run's words for tests: the catalogs as the app ships them, in `lang`, as main.js sets
// them from ctx.messages when the app mounts.
import { readFileSync } from "node:fs";
import { catalogWords, setWords } from "../ui/words.js";

export const catalog = (lang: string): Record<string, string> =>
  JSON.parse(readFileSync(new URL(`../messages/${lang}.json`, import.meta.url), "utf8"));

/** Read the words in `lang` from now on (English fills what it lacks). */
export function useWords(lang: "en" | "ko" | "ja" | "zh" | "fr" | "de") {
  setWords(catalogWords(catalog(lang), catalog("en")), lang);
}
