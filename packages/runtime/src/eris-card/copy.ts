/** The words of her answer card (ADR 0637): command titles, the card's hint, the kept notice. */
import { type KeyOf, moduleText } from "../i18n/messages";
import type { Lang } from "../shell/copy";
import * as catalogs from "./catalogs";

const text = moduleText("erisCard", catalogs);

export type ErisCardCopyKey = KeyOf<keyof typeof catalogs.en, "erisCard">;

export function cardText(lang: Lang, key: ErisCardCopyKey, vars: Record<string, string> = {}) {
  return text(lang, key, vars);
}
