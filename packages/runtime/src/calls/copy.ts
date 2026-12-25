/** What Eris says of the calls she makes, and in them, from its catalogs (messages/, ADR 0250). */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export type CallsCopy = KeyOf<keyof typeof catalogs.en, "calls">;

const text = moduleText("calls", catalogs);

export const callsText = (lang: Language, key: CallsCopy, params?: MessageParams): string =>
  text(lang, key, params);
