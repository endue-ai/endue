// An app's words in its tests: the catalogs of its messages folder as the desk's runtime reads
// them, so a test says what the page says in any of the six languages without writing it out.
// Node only: it reads the files.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Catalogs, LANGUAGES, type Language, messageText } from "@endue-ai/bridge";

/** The words of the catalogs in `folder` (an app's `messages`). */
export function appWords(folder: string) {
  const catalogs = Object.fromEntries(
    LANGUAGES.map((language) => [
      language,
      JSON.parse(readFileSync(join(folder, `${language}.json`), "utf8")),
    ]),
  ) as Catalogs;
  /** The `t` of one language. */
  const sayIn =
    (language: Language = "en") =>
    (id: string, params?: Record<string, string | number>) =>
      messageText(catalogs, language, id, params);
  /** English, for tests that read the page. */
  return { catalogs, sayIn, say: sayIn("en") };
}
