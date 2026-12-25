// The page's words in English, from the catalog, for a test that draws a module without the desk's lookup.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type MessageCatalog, messageText } from "../../../packages/bridge/src/index";
import { useMessages } from "../ui/words.js";

export const words: Record<string, string> = JSON.parse(
  readFileSync(join(import.meta.dirname, "../messages/en.json"), "utf8"),
);
const en = words as unknown as MessageCatalog;

useMessages({ t: (id, params) => messageText({ en }, "en", id, params), language: () => "en" });
