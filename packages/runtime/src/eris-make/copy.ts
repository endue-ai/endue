/** The words of Eris's app and sketch tools (ADR 0807): command titles and her notices. */
import { type KeyOf, moduleText } from "../i18n/messages";
import type { Lang } from "../shell/copy";
import * as catalogs from "./catalogs";

const text = moduleText("erisMake", catalogs);

export type ErisMakeCopyKey = KeyOf<keyof typeof catalogs.en, "erisMake">;

export function makeText(lang: Lang, key: ErisMakeCopyKey, vars: Record<string, string> = {}) {
  return text(lang, key, vars);
}

/** The words a made app's page throws when a reach is refused, in `lang` (ADR 0949). */
export function pageRefusals(lang: Lang) {
  return {
    refused: makeText(lang, "pageRefused"),
    chosen: makeText(lang, "pageChosenOnly"),
    undeclared: makeText(lang, "pageUndeclared"),
  };
}
