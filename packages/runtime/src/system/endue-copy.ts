/**
 * The words of the desk's endue AI tools (`endue-commands.ts`), from the system module's catalogs
 * (ADR 0250): their titles in the desk's language, and the one line each list answers with
 * (`gist`, ADR 0760), so her card says what it found ("에이전트 3개: Cloud, Quiet").
 */
import { type KeyOf, moduleText } from "../i18n/messages";
import type { Lang } from "../shell/copy";
import * as catalogs from "./catalogs";

const text = moduleText("system", catalogs);

type Id = KeyOf<keyof typeof catalogs.en, "system">;
export type EndueKey = KeyOf<Id, "endue">;

export const endueText = (
  lang: Lang,
  key: EndueKey,
  params?: Record<string, string | number>,
): string => text(lang, `endue.${key}` as Id, params);

/** What a list found, in one line: how many, and their names, as the desk's language separates them. */
export function listGist(
  lang: Lang,
  names: readonly string[],
  found: "agentsGist" | "spacesGist",
  none: "noAgents" | "noSpaces",
): string {
  const named = names.map((n) => n.trim()).filter(Boolean);
  if (!named.length) return endueText(lang, none);
  const list = named.join(endueText(lang, "listSeparator"));
  return endueText(lang, found, { n: named.length, names: list });
}
