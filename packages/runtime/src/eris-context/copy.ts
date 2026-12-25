/** The copy of what Eris knows (ADR 0124): command titles and answers. */
import { type KeyOf, moduleText } from "../i18n/messages";
import type { Lang } from "../shell/copy";
import * as catalogs from "./catalogs";

const text = moduleText("erisContext", catalogs);

export type ErisContextCopyKey = KeyOf<keyof typeof catalogs.en, "erisContext">;

export function ec(lang: Lang, key: ErisContextCopyKey, vars: Record<string, string> = {}): string {
  return text(lang, key, vars);
}
