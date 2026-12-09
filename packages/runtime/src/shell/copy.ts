/** Shell copy, from the shell's catalogs (messages/, ADR 0250). Short
 * statements, the user as subject, verbs on buttons. */
import type { Language } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export type Lang = Language;

const text = moduleText("shell", catalogs);

type Id = KeyOf<keyof typeof catalogs.en, "shell">;
/** The shell's own words; the new-agent bar's (`bar.*`, bar-new.ts) and the talk line's stay theirs. */
export type CopyKey = Exclude<Id, `bar.${string}`>;

export function t(lang: Lang, key: CopyKey, vars: Record<string, string | number> = {}): string {
  return text(lang, key, vars);
}

/** Any of the shell's words, the new-agent bar's included. */
export const shellText = (lang: Lang, key: Id, vars?: Record<string, string | number>) =>
  text(lang, key, vars);
