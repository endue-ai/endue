/** Her words in the messenger chat, from their catalogs (messages/, ADR 0250). */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export type MessengerCopy = KeyOf<keyof typeof catalogs.en, "messenger">;

const text = moduleText("messenger", catalogs);

export const messengerText = (lang: Language, key: MessengerCopy, params?: MessageParams): string =>
  text(lang, key, params);
