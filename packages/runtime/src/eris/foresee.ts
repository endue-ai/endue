/**
 * Her line read while the person still says it (ADR 0800). Once the words so far stood still for
 * `STILL_MS`, the desk's decision model is asked about them (`brain.foresee`), one ask at a time and
 * at most `MOST` a line, never twice for the same words. Its answer says how likely the line is
 * finished: a line it is sure is finished ends after `FORESEEN_END_MS` of quiet, one it is sure is
 * not waits the long pause, and anything else keeps the word list's pause (`endpoint.ts`). Nothing
 * runs before the line ends; the same answer serves the line's end in the core. Where the core asks
 * no decision model (`asked: false`), nothing more is asked for the line.
 */
import { END_UNFINISHED_MS } from "./endpoint";

/** Words that stood still this long (ms) are asked about. */
export const STILL_MS = 200;
/** At most this many asks a line. */
export const MOST = 4;
/** From this likelihood on, either way, the model's reading of the line's end is kept. */
export const SURE = 0.9;
/** The pause (ms) that ends a line the model is sure is finished. */
export const FORESEEN_END_MS = 250;

/** What the desk offers: ask about words, and hear what the model read of them. */
export interface ForeseeHost {
  /** Whether the decision model is asked about `text` (or was already). */
  ask(text: string): Promise<boolean>;
  /** The model's reading of words asked: how likely the line is finished, when it said. */
  onForeseen(listener: (text: string, finished: number | undefined) => void): () => void;
}

/** What two lines must share to be the same line: their letters and digits, lower-cased. */
export const keyOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

export class Foresight {
  readonly #host: ForeseeHost;
  readonly #off: () => void;
  /** How likely each line's words are finished, by key; this line's only. */
  #finished = new Map<string, number>();
  #asked = new Set<string>();
  #words = { text: "", at: 0 };
  #asks = 0;
  #waiting = false;
  /** This line asks nothing: not one to read, or the desk asks no model. */
  #quiet = true;
  /** Bumped by every line, so an ask of an earlier one changes nothing. */
  #line = 0;

  constructor(host: ForeseeHost) {
    this.#host = host;
    this.#off = host.onForeseen((text, finished) => {
      if (finished !== undefined) this.#finished.set(keyOf(text), finished);
    });
  }

  /** A new line from `now`; `asks` false for one nobody asked her to hear (hands-free's next). */
  start(now: number, asks = true): void {
    this.#finished.clear();
    this.#asked.clear();
    this.#words = { text: "", at: now };
    this.#asks = 0;
    this.#waiting = false;
    this.#quiet = !asks;
    this.#line += 1;
  }

  /** The words so far at `now`: asked about once they stood still. */
  heard(text: string, now: number): void {
    if (text !== this.#words.text) this.#words = { text, at: now };
    const key = keyOf(text);
    if (this.#quiet || this.#waiting || this.#asks >= MOST || !key) return;
    if (now - this.#words.at < STILL_MS || this.#asked.has(key)) return;
    this.#asked.add(key);
    this.#asks += 1;
    this.#waiting = true;
    const line = this.#line;
    const answered = (asked: boolean) => {
      if (line !== this.#line) return;
      this.#waiting = false;
      if (!asked) this.#quiet = true;
    };
    void this.#host.ask(text).then(answered, () => answered(true));
  }

  /** The pause (ms) that ends the line on these words, when the model is sure either way. */
  pause(text: string): number | undefined {
    const finished = this.#finished.get(keyOf(text));
    if (finished === undefined) return undefined;
    if (finished >= SURE) return FORESEEN_END_MS;
    return finished <= 1 - SURE ? END_UNFINISHED_MS : undefined;
  }

  dispose(): void {
    this.#off();
  }
}
