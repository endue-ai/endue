/**
 * The words of desk.describe in the desk's languages (ADR 0250). An answer is written in the language
 * its facts name (`Facts.language`): the desk's where a person reads it, English for a program that
 * only takes the answer (the CLI, an agent).
 */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export const describeText = moduleText("describe", catalogs);
/** A word of the answers: its English id without the prefix. */
export type DescribeKey = Parameters<typeof describeText>[1];
export type DescribeWords = (key: DescribeKey, params?: MessageParams) => string;

/** The words of an answer in `f`'s language; without one, in English. */
export const wordsIn =
  (f: { language?: Language | undefined }): DescribeWords =>
  (key, params) =>
    describeText(f.language ?? "en", key, params);

/** "a, b or c" and "a, b and c", as each language writes them. */
function list(items: readonly string[], language: Language, type: "disjunction" | "conjunction") {
  // British English: no comma before the last one.
  return new Intl.ListFormat(language === "en" ? "en-GB" : language, { type }).format(items);
}
export const orList = (items: readonly string[], language: Language = "en") =>
  list(items, language, "disjunction");
export const andList = (items: readonly string[], language: Language = "en") =>
  list(items, language, "conjunction");
