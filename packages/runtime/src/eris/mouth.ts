/**
 * Eris's mouth: one pulse per syllable (the mesh's rule for her voice), and her voice only where the
 * profile lets her speak aloud (`eris.manner.voice`). Without timestamps per syllable, each word's
 * time is shared evenly by its syllables.
 */
import type { Language } from "@endue-ai/bridge";
import type { WordTime } from "../bridge/types";
import type { Speech, TalkLang } from "./talk";

/** One syllable each: a Hangul block, a kana, a Han character. */
const BLOCKS = /[가-힣ぁ-ゖァ-ヺ一-鿿]/g;
const VOWELS = /[aeiouyàáâäèéêëìíîïòóôöùúûü]+/gi;

/** Syllables in a word: each block is one, Latin words count vowel groups; at least one. */
export function syllables(word: string): number {
  const blocks = word.match(BLOCKS)?.length ?? 0;
  const latin = word.replace(BLOCKS, " ").match(VOWELS)?.length ?? 0;
  return Math.max(1, blocks + latin);
}

/**
 * Pulse times (ms after the line starts): each word's syllables spread over the time until the next
 * word, or over its letters at `msPerChar` for the last one.
 */
export function syllablePulses(words: readonly WordTime[], msPerChar: number): number[] {
  const out: number[] = [];
  words.forEach((w, i) => {
    const next = words[i + 1];
    const span = next ? Math.max(0, next.at - w.at) : w.word.length * msPerChar;
    const n = syllables(w.word);
    for (let k = 0; k < n; k++) out.push(Math.round(w.at + (k * span * 0.9) / n));
  });
  return out;
}

/** Speaking time per character when a line has no timestamps (and to time syllables). */
const MS_PER_CHAR: Partial<Record<Language, number>> = { ko: 140, ja: 120, zh: 180 };
const LATIN_MS_PER_CHAR = 62;

/** How long one character of `lang` takes to say. */
export const msPerChar = (lang: Language): number => MS_PER_CHAR[lang] ?? LATIN_MS_PER_CHAR;

/** The locale she speaks and hears each of the desk's languages in. */
export const LOCALES: Record<TalkLang, string> = {
  en: "en-US",
  ko: "ko-KR",
  ja: "ja-JP",
  zh: "zh-CN",
  fr: "fr-FR",
  de: "de-DE",
};

/** Whether she speaks `lang`: every one of the desk's languages (ADR 0493). */
export const speaks = (lang: Language): lang is TalkLang => lang in LOCALES;

/**
 * Her voice as the profile allows it: `speak` while `allowed()` (the profile's `eris.manner.voice`)
 * in a language she speaks, else none, so her line is soul text only.
 */
export function voiceIf(
  allowed: () => boolean,
  speak: (text: string, lang: TalkLang) => Speech | null,
): (text: string, lang: Language) => Speech | null {
  return (text, lang) => (speaks(lang) && allowed() ? speak(text, lang) : null);
}
