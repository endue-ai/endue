/** The feed's words in the desk's languages (ADR 0625). */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

const text = moduleText("feed", catalogs);
export type FeedKey = KeyOf<keyof typeof catalogs.en, "feed">;

export const feedText = (lang: Language, key: FeedKey, params?: MessageParams): string =>
  text(lang, key, params);
