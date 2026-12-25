/**
 * Her voice through the desk's own output (audio.play, ADR 0610). endue AI's clips are decoded in
 * the page and played by the core, so an echo capture can take her voice out of the microphone and
 * the person can cut in over her ("잠깐", "wait"). Each clip is one line, sent in pieces of ten
 * seconds at most, with what it says; it ends with audio.played: done, hushed (a newer line or a
 * hush), or cut, with the words that cut her. A cut is heard before the line's end resolves, so
 * whoever listens for it hears it while the line is still hers.
 */
import type { Speech } from "./talk-types";
import { leveled } from "./voice-level";

/** How one of her lines ended. */
export interface VoicePlayed {
  line: string;
  reason: "done" | "hushed" | "cut";
  /** For a cut: the words that cut her, up to and with the cut-in. */
  heard?: string;
}

/** The desk's own output, as the shell reaches it over the core. */
export interface VoiceOutHost {
  /** Queue a piece of `line`: mono LINEAR16 at `sampleRate`; `last` ends the line. */
  play(
    line: string,
    samples: Int16Array,
    sampleRate: number,
    last: boolean,
    text?: string,
  ): Promise<void>;
  /** End the line playing at once; nothing when none plays. */
  hush(): Promise<void>;
  /** How each line ended; returns the unsubscribe. */
  onPlayed(listener: (played: VoicePlayed) => void): () => void;
}

/** A clip as mono samples (-1..1) at `sampleRate`. */
export interface Decoded {
  samples: Float32Array;
  sampleRate: number;
}

export type Decode = (bytes: ArrayBuffer) => Promise<Decoded>;

/** A line she says that the person can cut in on. */
export interface CutSpeech extends Speech {
  onCut(listener: (heard: string) => void): void;
}

/** The rate clips are decoded at: endue AI's voice is 24 kHz, and the core plays any rate. */
export const DECODE_RATE = 24_000;
/** The longest piece audio.play takes. */
export const PIECE_SECONDS = 10;

/** A clip of any format the page plays (mp3, wav, ogg), mixed down to one channel. */
export async function decodeClip(bytes: ArrayBuffer): Promise<Decoded> {
  if (typeof OfflineAudioContext === "undefined") throw Error("no audio decoder here");
  const buffer = await new OfflineAudioContext(1, 1, DECODE_RATE).decodeAudioData(bytes);
  const samples = new Float32Array(buffer.length);
  const channels = buffer.numberOfChannels;
  for (let c = 0; c < channels; c++) {
    const channel = buffer.getChannelData(c);
    for (let i = 0; i < channel.length; i++)
      samples[i] = (samples[i] ?? 0) + (channel[i] ?? 0) / channels;
  }
  return { samples, sampleRate: buffer.sampleRate };
}

/** Samples (-1..1) as LINEAR16. */
export function linear16(samples: Float32Array): Int16Array {
  return Int16Array.from(samples, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767));
}

const bytesOf = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer;

let lines = 0;

/**
 * Her clips (base64) played through `out`, each one line saying `text`, brought to the loudness
 * `level` names in dBFS when given (`voice-level.ts`, ADR 0919).
 */
export function deskVoice(out: VoiceOutHost, decode: Decode = decodeClip, level?: () => number) {
  return (data: string, text?: string): CutSpeech => {
    const line = `eris-${++lines}`;
    const cuts: ((heard: string) => void)[] = [];
    let ended = false;
    let finish: () => void = () => {};
    let fail: (error: unknown) => void = () => {};
    const done = new Promise<void>((resolve, reject) => {
      finish = resolve;
      fail = reject;
    });
    const end = () => {
      ended = true;
      off();
    };
    const off = out.onPlayed((played) => {
      if (played.line !== line || ended) return;
      end();
      if (played.reason === "cut") for (const cut of cuts) cut(played.heard ?? "");
      finish();
    });
    void (async () => {
      const { samples, sampleRate } = await decode(bytesOf(data));
      const pcm = linear16(level ? leveled(samples, level()) : samples);
      const step = Math.round(sampleRate * PIECE_SECONDS);
      if (!pcm.length) {
        end();
        finish();
        return;
      }
      for (let at = 0; at < pcm.length && !ended; at += step) {
        const last = at + step >= pcm.length;
        await out.play(line, pcm.subarray(at, at + step), sampleRate, last, at ? undefined : text);
      }
    })().catch((error) => {
      if (ended) return;
      end();
      fail(error);
    });
    return {
      done,
      waitForEnd: true,
      stop() {
        if (ended) return;
        end();
        finish();
        void out.hush().catch(() => {});
      },
      onCut(listener) {
        cuts.push(listener);
      },
    };
  };
}
