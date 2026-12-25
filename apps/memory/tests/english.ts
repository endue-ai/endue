// The app's words for tests: its catalogs read as the desk's runtime would, in a language.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { messagesFor } from "../../../packages/app-sdk/src/messages";

const app = join(import.meta.dirname, "..");
export const catalog = (language: string): Record<string, string | Record<string, string>> =>
  JSON.parse(readFileSync(join(app, `messages/${language}.json`), "utf8"));
export const catalogs = Object.fromEntries(
  ["en", "ko", "ja", "zh", "fr", "de"].map((language) => [language, catalog(language)]),
);

/** ctx.messages over the app's catalogs, in `language`. */
export async function words(language = "en") {
  const messages = messagesFor({
    language,
    folder: "messages",
    load: async (path) => catalog(path.slice("messages/".length).replace(/\.json$/, "")),
  });
  await messages.ready;
  return messages;
}

/** English, for the tests of the pure functions. */
export const english = await words();
/** A text of the English catalog, so that a new wording breaks no test. */
export const say = (id: string, params?: Record<string, string | number>) => english.t(id, params);
