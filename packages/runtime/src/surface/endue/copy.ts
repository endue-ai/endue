/**
 * Words of the person's endue agents and spaces: the agent bar's buttons and their windows' cards,
 * from the surfaces' catalogs (`surface/messages`, ids `surface.endue.*`, ADR 0250).
 */
import { type KeyOf, moduleText } from "../../i18n/messages";
import type { Lang } from "../../shell/copy";
import * as catalogs from "../catalogs";

const text = moduleText("surface.endue", catalogs);
const surface = moduleText("surface", catalogs);

export type EndueKey = KeyOf<keyof typeof catalogs.en, "surface.endue">;

export function endueText(
  lang: Lang,
  key: EndueKey,
  vars: Record<string, string | number> = {},
): string {
  return text(lang, key, vars);
}

/** The locale a day is written in for `lang` (`surface.locale`): en-US, ko-KR. */
export const endueLocale = (lang: Lang) => surface(lang, "locale");
