/** Her replies on the phone, from their catalogs (messages/, ADR 0250). */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export type PhoneCopy = KeyOf<keyof typeof catalogs.en, "phone">;

const text = moduleText("phone", catalogs);

export const phoneText = (lang: Language, key: PhoneCopy, params?: MessageParams): string =>
  text(lang, key, params);
