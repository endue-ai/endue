// The window in English, as an English desk shows it: the words of messages/en.json. Import it
// first (`import "./english"`) in a test that reads what the window says; `useLanguage` puts
// another language in its place, as a change of the desk's language does.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { messagesFor } from "../../../packages/app-sdk/src/messages";
import { useMessages } from "../ui/say.js";

const folder = join(import.meta.dirname, "..");

export const messages = messagesFor({
  language: "en",
  folder: "messages",
  load: async (path) => JSON.parse(readFileSync(join(folder, path), "utf8")),
});
await messages.ready;
useMessages(messages);

/** The window's own words, English. */
export const words: Record<string, unknown> = JSON.parse(
  readFileSync(join(folder, "messages/en.json"), "utf8"),
);

/** Ask for a language and wait until its catalog is in. */
export async function useLanguage(language: string) {
  if (messages.language() === language) return;
  const changed = new Promise<void>((resolve) => {
    const off = messages.onChange(() => {
      off();
      resolve();
    });
  });
  messages.set(language);
  await changed;
}
