/**
 * Eris's ear through endue AI (ADR 0515): while the profile's cloud voice is on, the turn's 20 ms
 * frames are kept as 16 kHz mono, up to the 18 s endue AI takes, and when she stops listening they
 * go to endue AI as one WAV. Its words are the turn's when they come within the deadline and say
 * something; otherwise the core's on-device words stand. Off, shorter than 0.3 s or longer than
 * 18 s, with no voice heard in it (ADR 0780), or in a language endue AI answered it does not have
 * (ADR 0874), nothing leaves the computer. The on-device recogniser still gives the words so far.
 */
import type { CloudLangs } from "./cloud-langs";
import { type CloudVoiceHost, inTime, miss } from "./cloud-voice";

export interface CloudEar {
  host: CloudVoiceHost;
  /** The profile's `eris.manner.cloudVoice`, read as the ear opens. */
  on: () => boolean;
  /** The languages endue AI is asked for, shared with her voice. */
  langs: CloudLangs;
  /** As a turn begins: find her agent on endue AI now, so her answer's first sentence does not wait. */
  warm?: () => void;
}

export const RATE = 16000;
export const MIN_TURN_MS = 300;
export const MAX_TURN_MS = 18_000;
/** A turn waits for endue AI's words this long at most. */
export const DICTATION_DEADLINE_MS = 2500;
const MAX_SAMPLES = (RATE * MAX_TURN_MS) / 1000;

/** `samples` at `rate` as 16 kHz: each output sample the mean of the input it spans. */
export function resample(samples: Int16Array, rate: number): Int16Array {
  if (rate === RATE) return samples;
  const ratio = rate / RATE;
  const out = new Int16Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const from = Math.floor(i * ratio);
    const to = Math.max(from + 1, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = from; j < to; j++) sum += samples[j] ?? 0;
    out[i] = Math.round(sum / (to - from));
  }
  return out;
}

/** A 16-bit mono WAV of `samples` at `rate`, in base64. */
export function wavBase64(samples: Int16Array, rate = RATE): string {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i);
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i] ?? 0, true);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** The audio of one turn, kept for endue AI. */
export class TurnAudio {
  #chunks: Int16Array[] = [];
  #length = 0;
  #over = false;

  add(samples: Int16Array, rate: number) {
    if (this.#over) return;
    const kept = resample(samples, rate);
    if (this.#length + kept.length > MAX_SAMPLES) {
      this.#over = true;
      this.#chunks = [];
      return;
    }
    this.#chunks.push(kept);
    this.#length += kept.length;
  }

  get ms(): number {
    return Math.round((this.#length * 1000) / RATE);
  }

  /** Whether endue AI takes the turn: neither too short nor too long. */
  get usable(): boolean {
    return !this.#over && this.ms >= MIN_TURN_MS;
  }

  samples(): Int16Array {
    const all = new Int16Array(this.#length);
    let at = 0;
    for (const chunk of this.#chunks) {
      all.set(chunk, at);
      at += chunk.length;
    }
    return all;
  }
}

/** endue AI's words for `turn` in time, or null for the desk's own. */
export async function cloudWords(
  cloud: CloudEar,
  turn: TurnAudio,
  lang: string,
): Promise<string | null> {
  if (!turn.usable) return null;
  const asked = cloud.host
    .dictate(wavBase64(turn.samples()), turn.ms, lang)
    .catch(() => miss("failed"));
  const heard = await inTime(asked, DICTATION_DEADLINE_MS, miss("timeout"));
  if (heard.ok) return heard.text.trim() || null;
  cloud.langs.missed(lang, heard.reason);
  return null;
}
