/**
 * Whether the person is still saying their line, frame by frame while she listens (`talk.ts`, ADR
 * 0611, ADR 0726). Two things say they are: a sound over the room's own noise, and words that keep
 * coming. The noise floor follows a steady sound (a fan, music, a room's hum) while no new words
 * come, so a loud room does not keep her listening; and words that stood still well past the line's
 * pause end it however loud the room is. A sound with no words at all for `NO_WORDS_MS` is noise.
 * Where the decision model reads the words so far (`foresee.ts`, ADR 0800), its sure reading of the
 * line's end sets the pause instead of the word list; so does the line-end model's sure hearing of
 * it (`turn-sight.ts`, ADR 0880). Where the two are sure and disagree, the word list decides.
 */
import type { Language } from "@endue-ai/bridge";
import type { Bands } from "../bridge/types";
import { endSilence } from "./endpoint";
import type { Foresight } from "./foresee";
import type { TurnSight } from "./turn-sight";

/** Mean band energy above this is speech, in a quiet room. */
export const SPEECH_LEVEL = 0.1;
/** Over the room's noise floor by this much is speech. */
export const SPEECH_MARGIN = 0.08;
/** The floor rises toward a steady sound with this time constant (ms), only while no words come. */
export const FLOOR_RISE_MS = 3000;
/** The floor holds while words came this recently (ms): the person is speaking. */
export const WORDS_RECENT_MS = 1000;
/** Words that stood still this long past the line's pause (ms) end it, however loud the room. */
export const WORDS_STILL_MS = 1500;
/** A loud sound that brought no word for this long (ms) is the room, not the person. */
export const NO_WORDS_MS = 8000;

const mean = (b: Bands) => b.reduce((a, v) => a + v, 0) / Math.max(1, b.length);

/** How the line stands after a frame. */
export interface LineState {
  /** The person said something: a sound over the floor, or words. */
  heard: boolean;
  /** Where the line ends if it ends now: the last sound or word of the person's. */
  lastLoud: number;
  /** The line ended: a pause after what was heard, or words that stood still. */
  ended: boolean;
  /** What was heard was the room: a sound with no words for `NO_WORDS_MS`. */
  noise: boolean;
}

export class LineWatch {
  readonly #foresight: Foresight | undefined;
  readonly #turns: TurnSight | undefined;
  #heard = false;
  #noise = false;
  #lastLoud = 0;
  #since = 0;
  #floor = 0;
  #at = 0;
  #words = { text: "", at: 0 };

  constructor(foresight?: Foresight, turns?: TurnSight) {
    this.#foresight = foresight;
    this.#turns = turns;
  }

  /**
   * A new listen from `now`; `heard` when it follows a cut-in, which is already speech; `asks`
   * false where nobody asked her to hear it, so its words are not read before it ends.
   */
  start(now: number, heard = false, words = "", asks = true): void {
    this.#foresight?.start(now, asks);
    this.#turns?.start();
    this.#heard = heard;
    this.#noise = false;
    this.#lastLoud = this.#since = this.#at = now;
    this.#floor = 0;
    this.#words = { text: words, at: now };
  }

  get heard(): boolean {
    return this.#heard;
  }

  /** The person's voice was heard, not the room's sound alone (ADR 0780). */
  get voiced(): boolean {
    return this.#heard && !this.#noise;
  }

  /**
   * One frame at `now` with its `bands` and the words heard so far; `tail`, the line's last eight
   * seconds as 16 kHz, where the ear keeps them, for the line-end model.
   */
  frame(
    now: number,
    bands: Bands,
    words: string,
    lang: Language,
    tail?: () => Int16Array | undefined,
  ): LineState {
    const text = words.trim();
    if (text !== this.#words.text) {
      this.#words = { text, at: now };
      if (text) {
        this.#heard = true;
        this.#lastLoud = now;
      }
    }
    const level = mean(bands);
    const dt = Math.max(0, now - this.#at);
    this.#at = now;
    if (level < this.#floor) this.#floor = level;
    else if (now - this.#words.at > WORDS_RECENT_MS) {
      this.#floor += (level - this.#floor) * (1 - Math.exp(-dt / FLOOR_RISE_MS));
    }
    if (level > Math.max(SPEECH_LEVEL, this.#floor + SPEECH_MARGIN)) {
      this.#heard = true;
      this.#lastLoud = now;
    }
    this.#foresight?.heard(text, now);
    if (this.#heard) this.#turns?.heard(now, this.#lastLoud, lang, tail);
    const read = this.#foresight?.pause(text);
    const sounded = this.#turns?.pause(this.#lastLoud, lang);
    const agree = read === undefined || sounded === undefined || read === sounded;
    const pause = (agree ? (read ?? sounded) : undefined) ?? endSilence(text, lang);
    const still = text !== "" && now - this.#words.at > pause + WORDS_STILL_MS;
    const noise = this.#heard && text === "" && now - this.#since > NO_WORDS_MS;
    this.#noise = noise;
    const ended = (this.#heard && now - this.#lastLoud > pause) || still || noise;
    const lastLoud = still ? Math.min(this.#lastLoud, this.#words.at) : this.#lastLoud;
    return { heard: this.#heard && !noise, lastLoud, ended, noise };
  }
}
