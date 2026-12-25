// The app's words for the tests: ctx.messages over the catalogs, and English read from en.json
// so that a new wording breaks no test.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { messagesFor } from "../../../packages/app-sdk/src/messages";
import { useMessages } from "../ui/words.js";

export const app = join(import.meta.dirname, "..");
const read = (language: string) =>
  JSON.parse(readFileSync(join(app, "messages", `${language}.json`), "utf8"));

/** The catalogs of every language, for the test host. */
export const catalogs = () =>
  Object.fromEntries(["en", "ko", "ja", "zh", "fr", "de"].map((l) => [l, read(l)]));

/** ctx.messages in one of the app's languages, its catalogs in. */
export async function words(language = "en") {
  const messages = messagesFor({
    language,
    folder: "messages",
    load: async (p) => read(p.slice(9, -5)),
  });
  await messages.ready;
  return messages;
}

/** The English text of `id`, with its parameters. */
export const en = await words("en");
export const say = (id: string, params?: Record<string, string | number>) => en.t(id, params);

/** The modules that draw texts read English: for a test of one of them that mounts no window. */
export const useEnglish = () => useMessages(en);
