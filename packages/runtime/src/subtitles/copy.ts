/** Live subtitles' words (ADR 0832), from their catalogs (messages/, ADR 0250). */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export type SubtitlesCopy = KeyOf<keyof typeof catalogs.en, "subtitles">;

const text = moduleText("subtitles", catalogs);

export const subtitlesText = (lang: Language, key: SubtitlesCopy, params?: MessageParams): string =>
  text(lang, key, params);

/** A language's name in `lang`, as the desk words it ("English", "영어"). */
export function languageName(lang: Language, of: Language): string {
  try {
    return new Intl.DisplayNames([lang], { type: "language" }).of(of) ?? of;
  } catch {
    return of;
  }
}
