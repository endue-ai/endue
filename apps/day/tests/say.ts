// The app's words in tests: its catalogs as the desk's runtime reads them, so a test says what the
// page says in any of the six languages without writing the English out.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Catalogs,
  LANGUAGES,
  type Language,
  messageText,
} from "../../../packages/bridge/src/index";

const folder = join(import.meta.dirname, "../messages");
export const catalogs = Object.fromEntries(
  LANGUAGES.map((language) => [
    language,
    JSON.parse(readFileSync(join(folder, `${language}.json`), "utf8")),
  ]),
) as Catalogs;

/** The `t` of one language. */
export const sayIn =
  (language: Language = "en") =>
  (id: string, params?: Record<string, string | number>) =>
    messageText(catalogs, language, id, params);

/** English, for tests that read the page. */
export const say = sayIn("en");
