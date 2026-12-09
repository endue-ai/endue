/** The theme studio's words, in the shell's languages. */
import type { Language } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export type StudioLang = Language;

const text = moduleText("themeStudio", catalogs);

export type StudioCopy = KeyOf<keyof typeof catalogs.en, "themeStudio">;

export function studioText(lang: StudioLang, key: StudioCopy): string {
  return text(lang, key);
}
