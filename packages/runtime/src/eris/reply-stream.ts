/**
 * Her reply's sentences as the brain streams it (ADR 0611): each finished sentence once, as soon as
 * text after its end arrives, and the unfinished tail when the reply ends, or once the brain has
 * gone quiet for `SETTLE_MS` after a tail that ends as a sentence does (`settled`): a one-sentence
 * answer, or an answer's last sentence, does not wait for the reply to end. The text so far only
 * grows; a shorter one (the brain started over) gives nothing until it passes what was given.
 */
import { sentences } from "./cloud-voice";

/** How long the brain is quiet after a tail that ends a sentence before the tail is given. */
export const SETTLE_MS = 130;

/**
 * A tail that ends a sentence: its last mark ends it, not a number ("3." of "3.5", "1." of a list)
 * or a title before a name ("Dr."), and quotes or brackets may close after it.
 */
const ENDED = /(?<![\d.])[.!?。！？]+["'”’」』)\]]*\s*$/u;
const TITLE = /(?:^|\s)(?:mr|mrs|ms|dr|prof|st|jr|sr|vs|e\.g|i\.e|cf|fig)\.\s*$/iu;

/** The sentence segments of `text`, as they stand in it, without cleaning. */
function segments(text: string, lang: string): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl)
    return [...new Intl.Segmenter(lang, { granularity: "sentence" }).segment(text)].map(
      (s) => s.segment,
    );
  return text.split(/(?<=[.!?。！？]\s+)/);
}

export class ReplyStream {
  readonly #lang: string;
  /** Characters of the reply already given as sentences. */
  #given = 0;

  constructor(lang: string) {
    this.#lang = lang;
  }

  /** The sentences that finished in `soFar` since the last call. */
  more(soFar: string): string[] {
    if (soFar.length <= this.#given) return [];
    const parts = segments(soFar.slice(this.#given), this.#lang);
    // The last segment may still grow: it is a sentence only once another follows it.
    const done = parts.slice(0, -1);
    this.#given += done.reduce((n, part) => n + part.length, 0);
    return done.flatMap((part) => sentences(part, this.#lang));
  }

  /**
   * The brain has been quiet after `soFar` for `SETTLE_MS`: its tail, if it ends as a sentence
   * does. Text that comes after it is the next sentence.
   */
  settled(soFar: string): string[] {
    const rest = soFar.slice(this.#given);
    if (!rest.trim() || !ENDED.test(rest) || TITLE.test(rest)) return [];
    this.#given = soFar.length;
    return sentences(rest, this.#lang);
  }

  /** The reply ended as `full`: the sentences not given yet. */
  end(full: string): string[] {
    const rest = full.length > this.#given ? full.slice(this.#given) : "";
    this.#given = Math.max(this.#given, full.length);
    return sentences(rest, this.#lang);
  }
}

const SENTENCE_END = /[.!?。！？\n]/gu;

/** `text` from the start of the sentence that holds character `at`. */
export function sentenceFrom(text: string, at: number): string {
  let start = 0;
  for (const end of text.slice(0, at).matchAll(SENTENCE_END)) start = (end.index ?? 0) + 1;
  return text.slice(start).trim();
}
