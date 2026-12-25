/** The settings window's words, from its catalogs (messages/, ADR 0250). */
import type { Language } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export type SettingsLanguage = Language;

const text = moduleText("settingsUi", catalogs);

export type SettingsCopy = Exclude<
  KeyOf<keyof typeof catalogs.en, "settingsUi">,
  `account.${string}`
>;

export const settingsText = (lang: SettingsLanguage, key: SettingsCopy): string => text(lang, key);
