/**
 * How loud her voice plays (ADR 0919): each clip of hers is brought to one loudness before the desk
 * plays it, loud unless the person chose otherwise (`desk.eris.volume`), so a quiet clip from endue
 * AI and a loud one sound alike and she is heard over the room. Its peaks are bent under full scale,
 * never clipped. The system's own volume still sets how loud that is in the end.
 */

import { ERIS_VOLUME, VOLUME_CHOICES } from "../core/defaults";

/** The setting, and its choices. */
export const VOLUME_SETTING = ERIS_VOLUME;
export type VoiceVolume = (typeof VOLUME_CHOICES)[number];

/** The loudness each choice brings a clip to, in dBFS RMS over its sounding samples. */
export const VOLUME_DB: Record<VoiceVolume, number> = { quiet: -24, normal: -18, loud: -13 };
/** A clip is made at most this much louder (×8, 18 dB), and at least this much quieter. */
const MAX_GAIN = 8;
const MIN_GAIN = 0.25;
/** Samples quieter than this are the silence around her words, left out of the loudness. */
const FLOOR = 10 ** (-50 / 20);
/** Above this the peaks bend towards full scale, never past it. */
const KNEE = 0.85;

/** The setting's value as a choice: loud unless it names another. */
export function volumeOf(value: unknown): VoiceVolume {
  return (VOLUME_CHOICES as readonly unknown[]).includes(value) ? (value as VoiceVolume) : "loud";
}

/** `samples` (-1..1) brought to `db` dBFS RMS, their peaks bent under full scale; silence stays. */
export function leveled(samples: Float32Array, db: number): Float32Array {
  let sum = 0;
  let n = 0;
  for (const v of samples) {
    if (Math.abs(v) < FLOOR) continue;
    sum += v * v;
    n += 1;
  }
  if (n === 0) return samples;
  const rms = Math.sqrt(sum / n);
  const gain = Math.min(MAX_GAIN, Math.max(MIN_GAIN, 10 ** (db / 20) / rms));
  return samples.map((v) => bend(v * gain));
}

/** A sample past the knee bent smoothly towards ±1. */
function bend(v: number): number {
  const a = Math.abs(v);
  if (a <= KNEE) return v;
  const over = (a - KNEE) / (1 - KNEE);
  return Math.sign(v) * (KNEE + (1 - KNEE) * Math.tanh(over));
}
