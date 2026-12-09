// The app's English words for tests that call its pure functions without mounting it: importing
// this holds the catalog the way a mounted app does (say.js).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { messagesFor } from "../../../packages/app-sdk/src/messages";
import { useMessages } from "../ui/say.js";

const app = join(import.meta.dirname, "..");
export const catalog = (language: string) =>
  JSON.parse(readFileSync(join(app, `messages/${language}.json`), "utf8"));

/** ctx.messages over the app's own catalogs, in a language. */
export async function words(language = "en") {
  const messages = messagesFor({
    language,
    folder: "messages",
    load: async (path) => catalog(path.slice("messages/".length).replace(/\.json$/, "")),
  });
  await messages.ready;
  return messages;
}

useMessages(await words());
