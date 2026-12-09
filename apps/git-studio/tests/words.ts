// The app's catalogs for the tests: what the page says is read from messages/, never retyped here.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LANGUAGES,
  type Language,
  type MessageCatalog,
  messageText,
} from "../../../packages/bridge/src/index";
import { useMessages } from "../ui/words.js";

/** The catalogs by language, as the `messages` folder holds them. */
export const catalogs = Object.fromEntries(
  LANGUAGES.map((language) => [
    language,
    JSON.parse(
      readFileSync(join(import.meta.dirname, "../messages", `${language}.json`), "utf8"),
    ) as MessageCatalog,
  ]),
) as Record<Language, MessageCatalog>;

/** What the page says in a language (English by default): `words("dialog.cancel")`. */
export const words = (id: string, params?: Record<string, string | number>, language = "en") =>
  messageText(catalogs, language as Language, id, params);

/** A page's messages in `language`; `change(next)` is a language change, as the desk sends it. */
export function pageMessages(language: Language = "en") {
  let current = language;
  const listeners = new Set<() => void>();
  return {
    t: (id: string, params?: Record<string, string | number>) => words(id, params, current),
    language: () => current,
    onChange: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ready: Promise.resolve(),
    change(next: Language) {
      current = next;
      for (const listener of listeners) listener();
    },
  };
}

/** Use English for a view built without a studio (the overlay's dialogs). */
export const useEnglish = () => useMessages(pageMessages());
