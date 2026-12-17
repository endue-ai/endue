/** What her work's islands say (ADR 0800): their cards, their commands and the way back. */
import { type KeyOf, moduleText } from "../i18n/messages";
import type { Lang } from "../shell/copy";
import * as catalogs from "./catalogs";

const text = moduleText("islands", catalogs);

export type IslandsCopyKey = KeyOf<keyof typeof catalogs.en, "islands">;

export function islandsText(
  lang: Lang,
  key: IslandsCopyKey,
  vars: Record<string, string | number> = {},
): string {
  return text(lang, key, vars);
}
