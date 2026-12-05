// The desk's own words in the person's language, from its catalogs (messages/{en,ko}.json, ADR 0250):
// the crash card, the link questions and the shell's notices (SH-02). A missing Korean line falls back
// to the English one.
import { type MessageParams, messageText } from "@endue-ai/bridge";
import en from "./messages/en.json";
import ko from "./messages/ko.json";
import type { Lang } from "./updates";

export type { Lang };

/** The line `id` in `lang`, with `params` filled in. */
export const words = (lang: Lang, id: string, params?: MessageParams): string =>
  messageText({ en, ko }, lang, id, params);
