/** The theme studio's words, in the shell's languages. */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export type StudioLang = Language;

const text = moduleText("themeStudio", catalogs);

export type StudioCopy = KeyOf<keyof typeof catalogs.en, "themeStudio">;

export function studioText(lang: StudioLang, key: StudioCopy, params?: MessageParams): string {
  return text(lang, key, params);
}

/** The studio's words in the language in force when they are read. */
export type StudioWords = (key: StudioCopy, params?: MessageParams) => string;
export const studioWords =
  (lang: () => StudioLang): StudioWords =>
  (key, params) =>
    text(lang(), key, params);
