/** Eris's words in the desk's languages. */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

type ErisLang = Language;

const text = moduleText("eris", catalogs);
type Id = KeyOf<keyof typeof catalogs.en, "eris">;

export const erisText = (lang: ErisLang, key: Id, params?: MessageParams) =>
  text(lang, key, params);
