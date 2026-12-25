/**
 * The words that cut her off (ADR 0610, ADR 0612), as the core hears them over her voice
 * (`crates/desk-core/src/core_audio/cut_in/words.rs`, whose lists a test holds these to):
 * "잠깐", "wait", "stop" … in the desk's six languages. Korean, Japanese and Chinese match at the start of
 * a word (or of the words, which Japanese and Chinese do not space); the others match whole words.
 * A cut-in counts among the first three words.
 */
import type { Language } from "@endue-ai/bridge";

export const CUT_INS: Readonly<Record<Language, readonly string[]>> = {
  ko: ["잠깐", "잠시만", "아니", "멈춰", "그만", "스톱", "됐어"],
  en: ["wait", "hold on", "hang on", "no", "stop", "enough", "never mind", "cancel"],
  ja: ["待って", "まって", "ちょっと待って", "ストップ", "いや", "やめて", "止めて"],
  zh: ["等等", "等一下", "停", "不对", "不是", "别说了"],
  fr: ["attends", "attendez", "non", "stop", "arrête", "arrêtez"],
  de: ["warte", "warten", "nein", "stopp", "stop", "halt"],
};

/** A cut-in counts among this many first words. */
export const FIRST_WORDS = 3;

const PREFIXED = new Set<Language>(["ko", "ja", "zh"]);

/** Lower case without the punctuation around words, as the core reads them. */
export function normal(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .trim();
}

/** The words of `text`, each `normal`. */
export function wordsOf(text: string): string[] {
  return text
    .split(/\s+/)
    .map(normal)
    .filter((word) => word.length > 0);
}

/**
 * Where a cut-in of `lang` among the first words of `words` ends (how many words it takes up to
 * and with it); null when there is none.
 */
export function cutIn(lang: Language, words: readonly string[]): number | null {
  const phrases = CUT_INS[lang];
  const prefix = PREFIXED.has(lang);
  const first = words.slice(0, FIRST_WORDS);
  for (const [at, word] of first.entries()) {
    for (const phrase of phrases) {
      const parts = phrase.split(" ");
      const taken = words.slice(at, at + parts.length);
      const found = prefix
        ? word.startsWith(phrase) || (at === 0 && words.join("").startsWith(phrase))
        : taken.length === parts.length && taken.every((w, i) => w === parts[i]);
      if (found) return at + (prefix ? 1 : parts.length);
    }
  }
  return null;
}
