/** The words of Eris's work in a folder (ADR 0892), in the desk's languages. */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

const text = moduleText("work", catalogs);
export type WorkKey = KeyOf<keyof typeof catalogs.en, "work">;

export const workText = (lang: Language, key: WorkKey, params?: MessageParams): string =>
  text(lang, key, params);
