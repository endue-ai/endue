/**
 * Eris's mouth: one pulse per syllable (the mesh's rule for her voice) and the platform's speech
 * synthesis, only where the profile lets her speak aloud (`eris.manner.voice`). Without timestamps
 * per syllable, each word's time is shared evenly by its syllables.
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

/** The locale she speaks and hears each of the desk's languages in. */
export const LOCALES: Record<TalkLang, string> = {
  en: "en-US",
  ko: "ko-KR",
  ja: "ja-JP",
  zh: "zh-CN",
  fr: "fr-FR",
  de: "de-DE",
};
/**
 * System voices by preference: a bright male voice first (ADR 0446), then the ones she used before,
 * so a system without a male voice in the language still speaks. Korean ships few male voices: the
 * downloadable ones come first, then macOS's built-in Reed, Eddy and Rocko. Japanese, Chinese,
 * French and German put macOS's and Windows's male voices before their default ones (ADR 0493).
 */
export const VOICES: Record<TalkLang, readonly string[]> = {
  ko: [
    "Minsu",
    "Jian",
    "Microsoft InJoon",
    "Reed",
    "Eddy",
    "Rocko",
    "Yuna",
    "유나",
    "Microsoft Heami",
  ],
  en: [
    "Evan",
    "Nathan",
    "Tom",
    "Aaron",
    "Alex",
    "Daniel",
    "Oliver",
    "Microsoft Andrew",
    "Microsoft Guy",
    "Microsoft David",
    "Reed",
    "Eddy",
    "Samantha",
    "Ava",
    "Microsoft Aria",
    "Microsoft Zira",
    "Karen",
    "Serena",
  ],
  ja: ["Otoya", "Hattori", "Microsoft Ichiro", "Reed", "Eddy", "Kyoko", "Microsoft Haruka"],
  zh: ["Li-mu", "Microsoft Kangkang", "Reed", "Eddy", "Tingting", "Yu-shu", "Microsoft Huihui"],
  fr: [
    "Thomas",
    "Jacques",
    "Microsoft Paul",
    "Reed",
    "Eddy",
    "Audrey",
    "Amélie",
    "Microsoft Julie",
  ],
  de: ["Markus", "Yannick", "Microsoft Stefan", "Reed", "Eddy", "Anna", "Microsoft Hedda"],
};

/** Whether she speaks `lang`: every one of the desk's languages (ADR 0493). */
export const speaks = (lang: Language): lang is TalkLang => lang in LOCALES;

/**
 * Her voice as the profile allows it: `speak` while `allowed()` (the profile's `eris.manner.voice`)
 * in a language she speaks, else none, so her line is soul text only.
 */
export function voiceIf(
  allowed: () => boolean,
  speak: (text: string, lang: TalkLang) => Speech | null = speakAloud,
): (text: string, lang: Language) => Speech | null {
  return (text, lang) => (speaks(lang) && allowed() ? speak(text, lang) : null);
}

/** Say `text` with the platform's speech synthesis; null when the page has none. */
export function speakAloud(text: string, lang: TalkLang): Speech | null {
  const synth = typeof speechSynthesis === "undefined" ? undefined : speechSynthesis;
  if (!synth || typeof SpeechSynthesisUtterance === "undefined") return null;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = LOCALES[lang];
  const voices = synth
    .getVoices()
    .filter((v) => v.lang.toLowerCase().split(/[-_]/)[0] === lang && v.localService);
  // For other catalogs, utterance.lang selects the engine's default voice for the language.
  for (const name of VOICES[lang]) {
    const voice = voices.find((v) => v.name === name || v.name.startsWith(`${name} `));
    if (voice) {
      utterance.voice = voice;
      break;
    }
  }
  const done = new Promise<void>((resolve) => {
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
  });
  synth.cancel();
  synth.speak(utterance);
  return {
    done,
    stop: () => synth.cancel(),
  };
}
