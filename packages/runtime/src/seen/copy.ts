/** The words of what was on screen (ADR 0834), in the desk's languages. */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

const text = moduleText("seen", catalogs);
export type SeenKey = KeyOf<keyof typeof catalogs.en, "seen">;

export const seenText = (lang: Language, key: SeenKey, params?: MessageParams): string =>
  text(lang, key, params);
