/** The briefing's words in the desk's languages (ADR 0626). */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

const text = moduleText("briefing", catalogs);
export type BriefingKey = KeyOf<keyof typeof catalogs.en, "briefing">;

export const briefingText = (lang: Language, key: BriefingKey, params?: MessageParams): string =>
  text(lang, key, params);
