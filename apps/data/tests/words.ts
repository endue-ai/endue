// The app's catalogs for tests: `speak()` installs a language (English by default) for the modules
// that draw words, and `say("id")` is what English says for an id, to look for it on the page.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LANGUAGES,
  type Language,
  type MessageParams,
  messageText,
} from "../../../packages/bridge/src/index";
import { useMessages } from "../ui/words.js";

export const catalogs = Object.fromEntries(
  LANGUAGES.map((language) => [
    language,
    JSON.parse(
      readFileSync(join(import.meta.dirname, "..", "messages", `${language}.json`), "utf8"),
    ),
  ]),
);

/** The page's words in one language, as `ctx.messages` gives them. */
export function speak(language: Language = "en") {
  const messages = {
    t: (id: string, params?: MessageParams) => messageText(catalogs, language, id, params),
    language: () => language,
  };
  useMessages(messages);
  return messages;
}

/** What English, or another language, says for an id. */
export const say = (id: string, params?: MessageParams, language: Language = "en") =>
  messageText(catalogs, language, id, params);
