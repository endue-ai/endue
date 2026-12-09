/** The desktops' copy (ADR 0117), from their catalogs (messages/, ADR 0250):
 * short, the person as subject, verbs on buttons. */
import { type KeyOf, moduleText } from "../i18n/messages";
import type { Lang } from "../shell/copy";
import * as catalogs from "./catalogs";

const text = moduleText("desktops", catalogs);

export type DesktopsCopyKey = KeyOf<keyof typeof catalogs.en, "desktops">;

export function dt(lang: Lang, key: DesktopsCopyKey, vars: Record<string, string | number> = {}) {
  return text(lang, key, vars);
}
