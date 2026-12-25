// The app's catalogs in the tests: the words a test expects are read from messages/en.json, so a
// new wording breaks none of them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type AppMessages, messagesFor } from "../../../packages/app-sdk/src/messages";
import type { Language, MessageCatalog } from "../../../packages/bridge/src/index";
import { reasonText } from "../ui/said.js";

const folder = join(import.meta.dirname, "../messages");
export const catalog = (language: string): MessageCatalog =>
  JSON.parse(readFileSync(join(folder, `${language}.json`), "utf8"));
export const LANGUAGES: Language[] = ["en", "ko", "ja", "zh", "fr", "de"];
export const catalogs = Object.fromEntries(LANGUAGES.map((l) => [l, catalog(l)])) as Record<
  Language,
  MessageCatalog
>;

/** The messages an app is given, in `language`. */
export async function words(
  language: Language = "en",
): Promise<AppMessages & { set(language: unknown): void }> {
  const messages = messagesFor({
    language,
    folder: "messages",
    load: async (path) =>
      catalogs[path.replace(/^messages\//, "").replace(/\.json$/, "") as Language],
  });
  await messages.ready;
  return messages;
}

/** An English message, with its values put in. */
export const en = await words("en");
export const say = (id: string, params?: Record<string, string | number>) => en.t(id, params);

/** A reason a file shows no pages, in English. */
export const reasoned = (reason: Parameters<typeof reasonText>[1]) => reasonText(en.t, reason);
