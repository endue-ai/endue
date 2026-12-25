// The desk's own words in the person's language, from its catalogs (messages/<lang>.json, ADR 0250):
// the crash card, the link questions and the shell's notices (SH-02). A line a language lacks
// is the English one.
import { type MessageParams, messageText } from "@endue-ai/bridge";
import * as catalogs from "./catalogs";
import type { Lang } from "./updates";

export type { Lang };

/** The line `id` in `lang`, with `params` filled in. */
export const words = (lang: Lang, id: string, params?: MessageParams): string =>
  messageText(catalogs, lang, id, params);
