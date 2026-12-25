// The runtime's words come from catalogs beside each module (`<module>/messages/<lang>.json`, ADR
// 0250), read with the one lookup the apps' SDK uses too (@endue-ai/bridge `messageText`).
import { type Language, type MessageParams, messageText } from "@endue-ai/bridge";

/** A module's catalogs as JSON imports give them (its `catalogs.ts`): English's ids are the module's. */
export type ModuleCatalogs<Id extends string> = {
  en: Record<Id, string | { other: string; [form: string]: string }>;
} & Partial<Record<Exclude<Language, "en">, Partial<Record<Id, unknown>>>>;

/** The part of an id after its module's prefix: `frames.stop` is `stop` in frames. */
export type KeyOf<Id extends string, P extends string> = Id extends `${P}.${infer K}` ? K : never;

/**
 * A module's lookup: `text(lang, key, params)` reads `<prefix>.<key>` in `lang`, else in English.
 * The keys are the module's English ids without the prefix, so a typo is a type error.
 */
export function moduleText<Id extends string, P extends string>(
  prefix: P,
  catalogs: ModuleCatalogs<Id>,
): (lang: Language, key: KeyOf<Id, P>, params?: MessageParams) => string {
  const all = catalogs as Parameters<typeof messageText>[0];
  return (lang, key, params) => messageText(all, lang, `${prefix}.${key}`, params);
}

/** What says the language in force; without one yet, words are read in English. */
export interface Speaks {
  language?: (() => Language) | undefined;
}

/** `text` in the language `desk` speaks at each reading, so words asked for later follow a change. */
export function wordsOf<K extends string>(
  text: (lang: Language, key: K, params?: MessageParams) => string,
  desk: Speaks,
): (key: K, params?: MessageParams) => string {
  return (key, params) => text(desk.language?.() ?? "en", key, params);
}

/** A wire's value as a message key's last part: `in_progress` reads inProgress. */
export const camelKey = (value: string) =>
  value.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
