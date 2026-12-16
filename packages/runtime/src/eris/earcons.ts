/**
 * Her earcons (ADR 0602): short sounds that say what she is doing without a look. Wake, one high
 * tone, when her ear opens for a turn; done, a soft click, when a spoken command ran; problem, one
 * low tone, when a line found nothing or failed; asking, two high tones, when an act waits for a
 * spoken yes or a number; due, three rising tones, when a promise of hers comes due (ADR 0650).
 * A spoken turn has three more (ADR 0698, `turn-earcons.ts`): heard, two falling tones, when the
 * person's line ended; thinking, one soft low pulse, again and again while she thinks; answer, two
 * rising tones, as her answer begins. Her threads have three of their own, the softest
 * (ADR 0791, `thread-earcons.ts`): reached, a tick; value, two soft notes as a line comes back;
 * cut, a low tone.
 * Each is under 250 ms, made here with Web Audio (no file, no network),
 * and never louder than `QUIET`; a muted computer mutes them with everything else. The desk's
 * audio is not tied to a window, so they are heard over other apps. `desk.eris.earcons` turns
 * them off.
 */
import type { HandsFreeHeard } from "./talk-types";

export const EARCONS_SETTING = "desk.eris.earcons";

export type Earcon =
  | "wake"
  | "done"
  | "problem"
  | "asking"
  | "due"
  | "heard"
  | "thinking"
  | "answer"
  | "reached"
  | "value"
  | "cut";

/** One tone: its pitch (Hz), when it starts and how long it lasts (ms), and a softer peak. */
export interface Note {
  hz: number;
  at: number;
  ms: number;
  /** Its peak gain when softer than `QUIET`. */
  gain?: number;
}

export const NOTES: Record<Earcon, readonly Note[]> = {
  wake: [{ hz: 1320, at: 0, ms: 140 }],
  done: [{ hz: 2400, at: 0, ms: 40 }],
  problem: [{ hz: 300, at: 0, ms: 220 }],
  asking: [
    { hz: 1480, at: 0, ms: 90 },
    { hz: 1480, at: 140, ms: 90 },
  ],
  due: [
    { hz: 988, at: 0, ms: 60 },
    { hz: 1319, at: 80, ms: 60 },
    { hz: 1760, at: 160, ms: 80 },
  ],
  // Got it: a step down, so it closes where wake opened.
  heard: [
    { hz: 1175, at: 0, ms: 60, gain: 0.09 },
    { hz: 880, at: 70, ms: 90, gain: 0.09 },
  ],
  // A breath while she thinks: low, soft and round, under her voice and the person's.
  thinking: [{ hz: 523, at: 0, ms: 180, gain: 0.04 }],
  // Her answer begins: a step up, a fifth.
  answer: [
    { hz: 880, at: 0, ms: 50, gain: 0.08 },
    { hz: 1319, at: 60, ms: 90, gain: 0.08 },
  ],
  // Her threads (ADR 0791): softer than any of hers above.
  reached: [{ hz: 1760, at: 0, ms: 30, gain: 0.03 }],
  value: [
    { hz: 1175, at: 0, ms: 60, gain: 0.03 },
    { hz: 1568, at: 80, ms: 80, gain: 0.03 },
  ],
  cut: [{ hz: 262, at: 0, ms: 200, gain: 0.035 }],
};

/** The loudest an earcon gets, as a gain (0 to 1). */
export const QUIET = 0.12;
/** How fast a tone rises, in seconds. */
const ATTACK_S = 0.005;

/** The earcon a hands-free line's mark calls for; null for a line Eris works on. */
export function earconOf(mark: NonNullable<HandsFreeHeard["mark"]>): Earcon | null {
  if (mark === "working") return null;
  return mark;
}

export interface EarconDeps {
  /** `desk.eris.earcons`. */
  on(): boolean;
  /** Make the audio context once, when the first earcon plays; undefined without Web Audio. */
  context(): AudioContext | undefined;
}

export interface Earcons {
  play(earcon: Earcon): void;
  dispose(): void;
}

export function earcons(deps: EarconDeps): Earcons {
  let audio: AudioContext | undefined;
  return {
    play(earcon) {
      if (!deps.on()) return;
      audio ??= deps.context();
      if (!audio) return;
      if (audio.state === "suspended") void audio.resume().catch(() => {});
      const start = audio.currentTime;
      for (const note of NOTES[earcon]) {
        const tone = audio.createOscillator();
        const gain = audio.createGain();
        const from = start + note.at / 1000;
        const to = from + note.ms / 1000;
        tone.type = "sine";
        tone.frequency.value = note.hz;
        gain.gain.setValueAtTime(0, from);
        gain.gain.linearRampToValueAtTime(Math.min(QUIET, note.gain ?? QUIET), from + ATTACK_S);
        gain.gain.exponentialRampToValueAtTime(0.0001, to);
        tone.connect(gain).connect(audio.destination);
        tone.start(from);
        tone.stop(to);
      }
    },
    dispose() {
      void audio?.close().catch(() => {});
      audio = undefined;
    },
  };
}

/** A context for earcons alone: no microphone needed, unlike her ear's. */
export function earconContext(): AudioContext | undefined {
  if (typeof AudioContext === "undefined") return undefined;
  try {
    return new AudioContext();
  } catch {
    return undefined;
  }
}
