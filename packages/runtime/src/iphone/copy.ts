/** The words of an order followed on the iPhone (ADR 0954), from their catalogs (messages/, ADR 0250). */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export type IphoneCopy = KeyOf<keyof typeof catalogs.en, "iphone">;

const text = moduleText("iphone", catalogs);

export const iphoneText = (lang: Language, key: IphoneCopy, params?: MessageParams): string =>
  text(lang, key, params);
