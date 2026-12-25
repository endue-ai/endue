/**
 * Eris's ear through the bridge's microphone (audio.capture, ADR 0245), as inside CEF: the latest
 * 20 ms frame goes through the same analysis as the Web Audio path (a 256-point spectrum in dBFS,
 * MIN_DB..MAX_DB, into the nine sound bands), so she shows the input level while she listens, and
 * the core's on-device recogniser turns the capture into words (`transcribe`, ADR 0406): the words
 * so far while she listens, the final words when she stops. With the cloud voice on, endue AI
 * writes the turn down only when the device heard no words (`cloud-ear.ts`, ADR 0515, ADR 0730) in
 * a listen that heard a voice (ADR 0780): a silent one, or one stopped unread, asks no one. The
 * line's audio stays in memory, 16 kHz, for the voice check of a spoken approval (ADR 0613), and
 * its last eight seconds for the line-end model (ADR 0880). A line
 * that has words so far is not held up for the recogniser's final ones: those words stood through
 * the pause that ended the line, so the final words are awaited only `QUICK_FINAL_MS` (issue 1651).
 * Whether the final words, when they come after that, changed what stood is kept (`final`, ADR
 * 0878).
 */
import type { AudioLang } from "@endue-ai/bridge";
import type { Bands, ShellBridge } from "../bridge/types";
import { type CloudEar, cloudWords, TurnAudio } from "./cloud-ear";
import { type FinalWords, finalOf } from "./final-words";
import type { Ear } from "./talk";
import { TailAudio } from "./turn-sight";
import { bandsFromSpectrum } from "./voice";

/** The analyser's byte range in dBFS: a quiet room reads 0, a near voice about two thirds. */
export const MIN_DB = -90;
export const MAX_DB = -25;
/** After the capture stops, its final words are awaited this long… */
export const FINAL_WORDS_MS = 2000;
/** …or this long when it heard words already: they are the line, unless the final ones come now. */
export const QUICK_FINAL_MS = 300;
const SIZE = 256;
const SILENT: Bands = Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0]);

/** A Hann window, as the analyser applies (Blackman there; the bands cannot tell). */
const WINDOW = Float64Array.from(
  { length: SIZE },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (SIZE - 1)),
);

/** The analyser's byte spectrum of the last SIZE samples: `getByteFrequencyData` for LINEAR16. */
export function spectrumOf(samples: Int16Array): Uint8Array {
  const bins = new Uint8Array(SIZE / 2);
  const start = Math.max(0, samples.length - SIZE);
  const x = Float64Array.from(
    { length: SIZE },
    (_, i) => ((samples[start + i] ?? 0) / 32768) * (WINDOW[i] ?? 0),
  );
  for (let k = 0; k < bins.length; k++) {
    let re = 0;
    let im = 0;
    for (let n = 0; n < SIZE; n++) {
      const angle = (2 * Math.PI * k * n) / SIZE;
      re += (x[n] ?? 0) * Math.cos(angle);
      im -= (x[n] ?? 0) * Math.sin(angle);
    }
    const magnitude = Math.hypot(re, im) / SIZE;
    const db = magnitude > 0 ? 20 * Math.log10(magnitude) : -Infinity;
    bins[k] = Math.round(Math.min(1, Math.max(0, (db - MIN_DB) / (MAX_DB - MIN_DB))) * 255);
  }
  return bins;
}

/**
 * Why the ear did not open: `unheard`, this computer cannot turn speech into words (no microphone
 * was opened); `speech-refused`, the OS refused speech recognition.
 */
export type NoEar = "unheard" | "speech-refused";

/**
 * The ear over `capture`, hearing words in `lang`; null when the person or the OS refused the
 * microphone, or there is none. With `wake`, a wake capture (ADR 0503): it hears nothing until her
 * name, then calls `onWake`; `unlearned` when no saying of her name is learned yet. Otherwise, while
 * `cloud` is on, endue AI hears the turn too (ADR 0515); a wake capture never sends it the audio. As
 * the turn begins (the ear opens, or her name is heard), `cloud` finds her agent ahead of her answer.
 * With `echo`, her voice played through the desk is taken out of it (ADR 0610); null where the
 * desk cannot take it out. With `"prefer"` it is taken out where the desk can, and the ear says so
 * (`echoed`, ADR 0877); elsewhere it hears plain.
 */
export async function captureEar(
  capture: NonNullable<ShellBridge["audio"]["capture"]>,
  lang: AudioLang,
  wake?: { onWake(): void },
  cloud?: CloudEar,
  echo?: boolean | "prefer",
): Promise<Ear | NoEar | "unlearned" | null> {
  // The line as 16 kHz: for endue AI while the cloud voice is on, and for the voice check. A wake
  // capture keeps none before her name: only the line said to her.
  const turn = new TurnAudio();
  const tail = new TailAudio();
  const toCloud = !wake && cloud?.on() === true;
  let named = !wake;
  let latest: Bands = SILENT;
  let closed = false;
  let words = "";
  let final: ((text: string) => void) | undefined;
  let finalWords: string | undefined;
  /** The words that stood when the line closed, and how its final words compared with them. */
  let stood: string | undefined;
  let compared: FinalWords | undefined;
  const mic = await capture(
    (frame) => {
      if (closed) return;
      latest = bandsFromSpectrum(spectrumOf(frame.samples), frame.sampleRate);
      if (!named) return;
      turn.add(frame.samples, frame.sampleRate);
      tail.add(frame.samples, frame.sampleRate);
    },
    // Stopped from the rail, or the device went: the level falls silent, not on its last frame.
    () => {
      latest = SILENT;
    },
    {
      transcribe: { lang },
      ...(wake
        ? {
            wakeWord: true,
            onWake: () => {
              named = true;
              cloud?.warm?.();
              wake.onWake();
            },
          }
        : {}),
      ...(echo ? { echo: true } : {}),
      onHeard: (text, done) => {
        words = text;
        if (!done) return;
        finalWords = text;
        if (stood !== undefined) compared ??= finalOf(stood, text);
        final?.(text);
      },
    },
  ).catch(() => null);
  if (!mic || typeof mic === "string") return mic;
  if (echo === true && mic.echo !== true) {
    await mic.stop().catch(() => {});
    return null;
  }
  if (!wake) cloud?.warm?.();
  return {
    live: true,
    words: true,
    ...(echo && mic.echo === true ? { echoed: true } : {}),
    bands: () => (closed ? SILENT : latest),
    interim: () => words,
    voice: () => (turn.usable ? turn.samples() : undefined),
    tail: () => tail.samples(),
    final: () => compared,
    async close(voiced = true) {
      if (closed) return "";
      closed = true;
      if (words.trim() && finalWords === undefined) stood = words;
      const wait = words.trim() ? QUICK_FINAL_MS : FINAL_WORDS_MS;
      const heard = new Promise<string>((resolve) => {
        if (finalWords !== undefined) return resolve(finalWords);
        final = resolve;
        setTimeout(() => resolve(words), wait);
      });
      // The recogniser may take its time over the final words: the line does not wait for it.
      const stopped = mic.stop();
      // The device's words first: endue AI writes the line down only when it heard none (ADR 0730),
      // only a line with a voice in it (ADR 0780), and not in a language it does not have (ADR 0874).
      const local = (await heard).trim();
      if (local || !voiced || !cloud || !toCloud || !cloud.langs.open(lang)) {
        stopped.catch(() => {});
        return local;
      }
      await stopped;
      return (await cloudWords(cloud, turn, lang)) ?? local;
    },
  };
}
