/**
 * Her line's end, heard from how it was said (ADR 0880). Once the person was quiet for `QUIET_MS`
 * after a sound or a word, the line-end model on this computer hears the line's last eight seconds
 * (`audio.turn.check`), one ask at a time, once per quiet stretch and `MOST` a line. In a language
 * it was measured in, a line it is sure is complete ends after `HEARD_END_MS` of quiet, one it is
 * sure is unfinished waits the long pause, and anything else keeps the other readings
 * (`line-end.ts`). Each language's bounds of sure come from the model's test set on this desk's
 * own features: at most 1% of unfinished lines read as complete (a cut-off), and at most 2% of
 * complete lines read as unfinished (a longer wait). A sound or word after the ask makes its answer
 * stale. The audio is kept only as the last eight seconds, in memory (`TailAudio`).
 */
import type { Language } from "@endue-ai/bridge";
import { RATE, resample } from "./cloud-ear";
import { END_UNFINISHED_MS } from "./endpoint";

/** Quiet this long (ms) after the person's last sound or word is heard by the model. */
export const QUIET_MS = 200;
/** At most this many asks a line. */
export const MOST = 6;
/** The pause (ms) that ends a line the model is sure is complete. */
export const HEARD_END_MS = 250;
/** The audio the model hears: the line's last eight seconds. */
export const TAIL_SAMPLES = 8 * RATE;

/**
 * Per language, how likely a line must be complete (or at most, unfinished) for the model to be
 * sure: picked on its test set (ADR 0880), the lowest and the highest that keep the wrong answers
 * within 1% and 2%.
 */
export const BOUNDS: Readonly<Record<Language, { ended: number; unfinished: number }>> = {
  ko: { ended: 0.964, unfinished: 0.252 },
  ja: { ended: 0.976, unfinished: 0.101 },
  zh: { ended: 0.985, unfinished: 0.037 },
  en: { ended: 0.987, unfinished: 0.09 },
  fr: { ended: 0.977, unfinished: 0.114 },
  de: { ended: 0.985, unfinished: 0.357 },
};

/** What the desk offers: how likely a line is complete, 0 to 1; undefined while the model is off. */
export interface TurnHost {
  ended(samples: Int16Array): Promise<number | undefined>;
}

export class TurnSight {
  readonly #host: TurnHost;
  /** Bumped by every line, so an answer about an earlier one changes nothing. */
  #line = 0;
  #asks = 0;
  #waiting = false;
  /** The quiet stretch asked about last, by the time it began. */
  #asked: number | undefined;
  /** The model's answer about a quiet stretch. */
  #heard: { at: number; ended: number } | undefined;

  constructor(host: TurnHost) {
    this.#host = host;
  }

  start(): void {
    this.#line += 1;
    this.#asks = 0;
    this.#waiting = false;
    this.#asked = this.#heard = undefined;
  }

  /** At `now`, the person last loud at `lastLoud`: heard once they were quiet `QUIET_MS`. */
  heard(now: number, lastLoud: number, lang: Language, tail?: () => Int16Array | undefined): void {
    if (!BOUNDS[lang] || !tail || this.#waiting || this.#asks >= MOST) return;
    if (now - lastLoud < QUIET_MS || lastLoud === this.#asked) return;
    const samples = tail();
    if (!samples?.length) return;
    this.#asked = lastLoud;
    this.#asks += 1;
    this.#waiting = true;
    const line = this.#line;
    const answered = (ended: number | undefined) => {
      if (line !== this.#line) return;
      this.#waiting = false;
      if (ended !== undefined && Number.isFinite(ended)) this.#heard = { at: lastLoud, ended };
    };
    void this.#host.ended(samples).then(answered, () => answered(undefined));
  }

  /** The pause (ms) that ends the line quiet since `lastLoud`, when the model is sure either way. */
  pause(lastLoud: number, lang: Language): number | undefined {
    const bounds = BOUNDS[lang];
    const heard = this.#heard;
    if (!bounds || heard?.at !== lastLoud) return undefined;
    if (heard.ended >= bounds.ended) return HEARD_END_MS;
    return heard.ended <= bounds.unfinished ? END_UNFINISHED_MS : undefined;
  }
}

/** The last eight seconds of a line as 16 kHz, in memory only. */
export class TailAudio {
  readonly #ring = new Int16Array(TAIL_SAMPLES);
  #at = 0;
  #length = 0;

  add(samples: Int16Array, rate: number): void {
    const kept = resample(samples, rate);
    const from = Math.max(0, kept.length - TAIL_SAMPLES);
    for (let i = from; i < kept.length; i++) {
      this.#ring[this.#at] = kept[i] ?? 0;
      this.#at = (this.#at + 1) % TAIL_SAMPLES;
    }
    this.#length = Math.min(TAIL_SAMPLES, this.#length + kept.length - from);
  }

  samples(): Int16Array {
    const start = (this.#at - this.#length + TAIL_SAMPLES) % TAIL_SAMPLES;
    const out = new Int16Array(this.#length);
    const first = Math.min(this.#length, TAIL_SAMPLES - start);
    out.set(this.#ring.subarray(start, start + first));
    out.set(this.#ring.subarray(0, this.#length - first), first);
    return out;
  }
}
