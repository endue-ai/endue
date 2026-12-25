/**
 * Korean's particles go by the sound before them: 지민과 but 하나와, 7시로 but 강남역으로. A catalog
 * cannot know the word it is given, so a sentence that takes a name, a place or a time gets it with
 * its particle on. Only Korean's words are given one; every other language's come back as they are.
 */
import type { Language } from "@endue-ai/bridge";

/** The languages whose particles go by sound. */
const BY_SOUND: ReadonlySet<Language> = new Set(["ko"]);
const HANGUL = 0xac00;
/** ㄹ, the one closing sound after which 로 stays 로. */
const RIEUL = 8;

/** The closing sound of `word`'s last letter, 0 for none; a digit or a letter as it is read. */
function closing(word: string): number {
  const last = [...word.replace(/[\s\p{P}]+$/u, "")].at(-1) ?? "";
  const code = last.codePointAt(0) ?? 0;
  if (code >= HANGUL && code <= 0xd7a3) return (code - HANGUL) % 28;
  if (/[178LRlr]/u.test(last)) return RIEUL;
  return /[036MNmn]/u.test(last) ? 1 : 0;
}

/** Whether `word` ends in a consonant, as Korean's particles ask. */
export const closed = (word: string): boolean => closing(word) !== 0;

const joined = (after: string, open: string) => (lang: Language, word: string) =>
  BY_SOUND.has(lang) ? `${word}${closed(word) ? after : open}` : word;

/** 이 or 가: what a sentence is about. */
export const subject = joined("이", "가");
/** 은 or 는: what it sets against another. */
export const topic = joined("은", "는");
/** 과 or 와: with whom. */
export const together = joined("과", "와");
/** 이랑 or 랑: with whom, as people say it. */
export const beside = joined("이랑", "랑");
/** 이에요 or 예요: "it is", at the end. */
export const being = joined("이에요", "예요");
/** 으로 or 로: what is chosen. */
export const chosen = (lang: Language, word: string): string => {
  if (!BY_SOUND.has(lang)) return word;
  const sound = closing(word);
  return `${word}${sound !== 0 && sound !== RIEUL ? "으로" : "로"}`;
};
