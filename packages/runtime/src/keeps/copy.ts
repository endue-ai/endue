/** The words of what Eris keeps (ADR 0667), in the desk's languages. */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

const text = moduleText("keeps", catalogs);
export type KeepsKey = KeyOf<keyof typeof catalogs.en, "keeps">;

export const keepsText = (lang: Language, key: KeepsKey, params?: MessageParams): string =>
  text(lang, key, params);
