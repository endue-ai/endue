/**
 * Learning her name (ADR 0503): the person says it three times, each when she asks, and each saying
 * goes to the core's wake engine, which keeps its features and never the audio. A saying is the
 * stretch from the first loud frame to the quiet after it, with a little quiet on either side; a
 * saying the engine refuses (no speech, too long) is asked for again, once.
 */
import type { ShellBridge, WakeWord } from "../bridge/types";

/** The sayings her name is learned from. */
export const SAYINGS = 3;
/** A frame this loud is speech. */
const SPEECH_DB = -45;
/** This much quiet after speech ends a saying (20 ms frames). */
const END_FRAMES = 35;
/** Quiet kept before the saying. */
const LEAD_FRAMES = 10;
/** The longest a saying may run, and the longest she waits for one to start. */
const MAX_FRAMES = 150;
const WAIT_FRAMES = 400;
/** A microphone that sends nothing is given up on after this long. */
const STALL_MS = 10_000;

export interface LearnDeps {
  capture: NonNullable<ShellBridge["audio"]["capture"]>;
  wake: WakeWord;
  /** Ask for saying `n` of three: one line of hers. */
  ask(n: number): void;
}

/** Learn her name from three sayings; true once the engine has them all. */
export async function learnName(deps: LearnDeps): Promise<boolean> {
  let learned = 0;
  let tries = 0;
  while (learned < SAYINGS && tries < SAYINGS + 1) {
    deps.ask(learned + 1);
    const saying = await recordSaying(deps.capture);
    if (!saying) return false;
    try {
      learned = await deps.wake.learn(saying);
    } catch {
      tries += 1;
    }
  }
  return learned >= SAYINGS;
}

/**
 * One saying from its own capture, `longest` frames at most after it starts (a voice check's
 * saying runs longer than her name, ADR 0613); null with no microphone, or nothing said in time.
 */
export function recordSaying(
  capture: NonNullable<ShellBridge["audio"]["capture"]>,
  longest = MAX_FRAMES,
): Promise<Int16Array | null> {
  return new Promise((resolve) => {
    const kept: Int16Array[] = [];
    let frames = 0;
    let spoke = -1;
    let quiet = 0;
    let done = false;
    let stop: (() => Promise<void>) | undefined;
    const finish = (saying: Int16Array | null) => {
      if (done) return;
      done = true;
      clearTimeout(stall);
      void stop?.();
      resolve(saying);
    };
    const stall = setTimeout(() => finish(null), STALL_MS);
    const onFrame = (frame: { samples: Int16Array; rmsDb: number }) => {
      if (done) return;
      frames += 1;
      kept.push(frame.samples);
      const loud = frame.rmsDb > SPEECH_DB;
      if (spoke < 0) {
        if (loud) spoke = kept.length - 1;
        // Before the name only the last few quiet frames are kept.
        else if (kept.length > LEAD_FRAMES) kept.shift();
        if (frames > WAIT_FRAMES) finish(null);
        return;
      }
      quiet = loud ? 0 : quiet + 1;
      if (quiet >= END_FRAMES || kept.length - spoke >= longest) finish(joined(kept));
    };
    void capture(onFrame, () => finish(null)).then(
      (mic) => {
        if (!mic || typeof mic === "string") return finish(null);
        stop = () => mic.stop();
        if (done) void mic.stop();
      },
      () => finish(null),
    );
  });
}

function joined(parts: Int16Array[]): Int16Array {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
