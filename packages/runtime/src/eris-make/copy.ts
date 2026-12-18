/** The words of Eris's app and sketch tools (ADR 0806): command titles and her notices. */
import { type KeyOf, moduleText } from "../i18n/messages";
import type { Lang } from "../shell/copy";
import * as catalogs from "./catalogs";

const text = moduleText("erisMake", catalogs);

export type ErisMakeCopyKey = KeyOf<keyof typeof catalogs.en, "erisMake">;

export function makeText(lang: Lang, key: ErisMakeCopyKey, vars: Record<string, string> = {}) {
  return text(lang, key, vars);
}
