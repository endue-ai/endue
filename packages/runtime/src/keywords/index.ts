/**
 * The words a person says for the desk's own commands, in each of the desk's six languages (ADR
 * 0495): one table, read by the command registry when it registers a built-in, so Eris's ranking
 * finds the command from a line in any of them. The JSON files are the table itself: the core's
 * errand tests read the same files (crates/desk-core/tests/errands/desk.rs).
 */
import { LANGUAGES, type Language } from "@endue-ai/bridge";
import agents from "./agents.json";
import desk from "./desk.json";
import eris from "./eris.json";
import setup from "./setup.json";
import windows from "./windows.json";

/** A command's words, per language. */
export type Words = Record<Language, string[]>;

/** Every desk command with its words, by id. */
export const DESK_WORDS: Readonly<Record<string, Words>> = {
  ...windows,
  ...setup,
  ...desk,
  ...eris,
  ...agents,
};

/** The languages every entry carries: the desk's own (`LANGUAGES`). */
export const WORD_LANGUAGES: readonly Language[] = LANGUAGES;

/**
 * What a built-in registers as its keywords: the words its definition gives, then the table's in
 * every language, each once; undefined when it has neither.
 */
export function deskKeywords(id: string, own?: readonly string[]): string[] | undefined {
  const words = DESK_WORDS[id];
  if (!words) return own ? [...own] : undefined;
  const all = [...(own ?? []), ...WORD_LANGUAGES.flatMap((lang) => words[lang] ?? [])];
  return [...new Set(all)];
}

/** cmd.register's `keywords`, from the table and the definition's own words (ADR 0495). */
export function keywordsParam(id: string, own?: readonly string[]): { keywords?: string[] } {
  const keywords = deskKeywords(id, own);
  return keywords ? { keywords } : {};
}
