// The app's catalogs for the test host, and its English as the page says it: tests read the words
// from messages/en.json, so a new wording breaks none.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Language, MessageCatalog } from "../../../packages/bridge/src/index";

const app = join(import.meta.dirname, "..");
const LANGUAGES: Language[] = ["en", "ko", "ja", "zh", "fr", "de"];
export const catalog = (language: string): MessageCatalog =>
  JSON.parse(readFileSync(join(app, `messages/${language}.json`), "utf8"));

/** `messages` for createTestHost: every catalog of the app. */
export const messages = () => ({
  folder: "messages",
  catalogs: Object.fromEntries(LANGUAGES.map((one) => [one, catalog(one)])) as Partial<
    Record<Language, MessageCatalog>
  >,
});

const english = catalog("en");
/** One English message with its {parameters} filled in. */
export const say = (id: string, params: Record<string, string | number> = {}) => {
  const message = english[id];
  const text =
    typeof message === "string" ? message : params.count === 1 ? message?.one : message?.other;
  return (text ?? id).replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]));
};
