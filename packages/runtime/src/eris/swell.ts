/**
 * How her body takes sound (ADR 0570). The nine sound rings are read three to a shell; her whole
 * body swells with a voice and settles like something elastic: with her own as it leaves her core,
 * with the person's as it reaches her outer shell. Quiet, she only breathes. Time comes in as
 * arguments.
 */
import { MAX_DISPLACEMENT, type RingFrame } from "./voice";

/** What one frame of sound does to the body; shells are the outer one first. */
export interface Sound {
  /** Each shell's size (1 = at rest): the whole body's swell, the inner shells a little more. */
  scale: [number, number, number];
  /** How much of her own voice, or of a cue's wave, each shell carries (0..1). */
  say: [number, number, number];
  /** The person's voice at her outer shell and at her core (0..1). */
  hear: number;
  hearIn: number;
}

export const QUIET: Sound = { scale: [1, 1, 1], say: [0, 0, 0], hear: 0, hearIn: 0 };

/** The body grows by this much of itself at the full strength of her voice, and of the person's. */
export const SWELL_SAY = 0.34;
export const SWELL_HEAR = 0.2;
/** She draws in by this much while she thinks, and breathes by this much on BREATH_MS. */
export const DRAW_IN = 0.04;
export const BREATH = 0.012;
export const BREATH_MS = 4500;
const SPRING = 260;
const DAMP = 22;
/** The spring is stepped no coarser than this, so a long frame cannot throw it. */
const STEP_MS = 8;

/** The mean over rings `from`..`to` of what moves outwards (sign 1) or inwards (-1), in 0..1. */
const mean = (values: readonly number[], from: number, to: number, sign: 1 | -1, unit = 1) => {
  let sum = 0;
  for (let k = from; k <= to; k++) sum += Math.max(0, (sign * (values[k] ?? 0)) / unit);
  return Math.min(1, sum / (to - from + 1));
};

export class Swell {
  #size = 1;
  #speed = 0;
  #last: number | undefined;

  /** The body at `now`; `mull` is how far she is in thought (0..1). */
  update(
    rings: Pick<RingFrame, "disp" | "glow" | "mode">,
    mull: number,
    now: number,
    still = false,
  ): Sound {
    const elapsed = this.#last === undefined ? 16 : Math.min(100, Math.max(0, now - this.#last));
    this.#last = now;
    if (still) {
      // Reduced motion: nothing moves, and the shells still brighten with the sound.
      this.#size = 1;
      this.#speed = 0;
      const lit = (from: number, to: number) => mean(rings.glow, from, to, 1);
      return { scale: [1, 1, 1], say: [lit(6, 8), lit(3, 5), lit(0, 2)], hear: 0, hearIn: 0 };
    }
    const part = (from: number, to: number, sign: 1 | -1) =>
      mean(rings.disp, from, to, sign, MAX_DISPLACEMENT);
    const say: Sound["say"] = [part(6, 8, 1), part(3, 5, 1), part(0, 2, 1)];
    const hear = part(6, 8, -1);
    const hearMid = part(3, 5, -1);
    const hearIn = part(0, 2, -1);
    // A cue's wave in the quiet rings lights the shells but is no voice: only a voice swells her.
    const voiced = rings.mode !== "idle" && rings.mode !== "thinking";
    const want =
      1 +
      BREATH * Math.sin((2 * Math.PI * now) / BREATH_MS) -
      DRAW_IN * mull +
      (voiced ? SWELL_SAY * say[2] + SWELL_HEAR * hear : 0);
    for (let left = elapsed; left > 0; left -= STEP_MS) {
      const dt = Math.min(STEP_MS, left) / 1000;
      this.#speed += (SPRING * (want - this.#size) - DAMP * this.#speed) * dt;
      this.#size += this.#speed * dt;
    }
    const size = this.#size;
    return {
      scale: [
        size,
        size * (1 + 0.05 * say[1] + 0.02 * hearMid),
        size * (1 + 0.14 * say[2] + 0.04 * hearIn),
      ],
      say,
      hear,
      hearIn,
    };
  }
}
