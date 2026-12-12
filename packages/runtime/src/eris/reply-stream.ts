/**
 * Her reply's sentences as the brain streams it (ADR 0611): each finished sentence once, as soon as
 * text after its end arrives, and the unfinished tail only when the reply ends. The text so far
 * only grows; a shorter one (the brain started over) gives nothing until it passes what was given.
 */
import { sentences } from "./cloud-voice";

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

  /** The reply ended as `full`: the sentences not given yet. */
  end(full: string): string[] {
    const rest = full.length > this.#given ? full.slice(this.#given) : "";
    this.#given = Math.max(this.#given, full.length);
    return sentences(rest, this.#lang);
  }
}
