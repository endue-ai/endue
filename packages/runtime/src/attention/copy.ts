/** Reading the room's words, from their catalogs (messages/, ADR 0250). */
import type { AttentionSignal, Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export type AttentionCopy = KeyOf<keyof typeof catalogs.en, "attention">;

const text = moduleText("attention", catalogs);

export const attentionText = (lang: Language, key: AttentionCopy, params?: MessageParams): string =>
  text(lang, key, params);

/** A signal's name, as Settings lists it. */
export const signalText = (lang: Language, signal: AttentionSignal): string =>
  text(lang, `signal.${signal}`);

/** One to ten as catalog ids spell them (an id's part starts with a letter). */
const COUNTS = [
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
] as const;

/**
 * "Three things" as she says it (ADR 0631): one to ten as their catalogs word them, where digits
 * sound stiff aloud ("세 가지", "three things"); digits past ten.
 */
export function thingsText(lang: Language, count: number): string {
  const word = Number.isInteger(count) ? COUNTS[count - 1] : undefined;
  if (word) return text(lang, `things.${word}`);
  return text(lang, "things", { count });
}
