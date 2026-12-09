// The app's words in the tests: its own catalogs, read as the desk reads them. Importing this file
// gives the models and views the English ones; `words("de")` gives another language's.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { messagesFor } from "../../../packages/app-sdk/src/messages";
import { useMessages } from "../ui/say.js";

export const app = join(import.meta.dirname, "..");
export const catalog = (language = "en"): Record<string, unknown> =>
  JSON.parse(readFileSync(join(app, "messages", `${language}.json`), "utf8"));

export async function words(language = "en") {
  const messages = messagesFor({
    language,
    folder: "messages",
    load: async (path) => JSON.parse(readFileSync(join(app, path), "utf8")),
  });
  await messages.ready;
  return messages;
}

useMessages(await words());
