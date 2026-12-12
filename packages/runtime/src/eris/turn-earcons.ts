/**
 * The earcons of a spoken turn (ADR 0698), read from its phase each frame so the turn itself
 * (`talk.ts`) does not change: heard when listening ends after the person said words; thinking,
 * a soft pulse, from `THINK_PULSE_AFTER_MS` into thinking and every `THINK_PULSE_EVERY_MS` after,
 * so an answer that comes at once has none; answer once, as thinking turns into speaking. A line
 * said with no thinking before it (a refusal) has no answer earcon.
 */
import type { Earcon } from "./earcons";
import type { TalkPhase } from "./talk";

/** She thinks this long before her first pulse (ms). */
export const THINK_PULSE_AFTER_MS = 800;
/** Then a pulse this often (ms). */
export const THINK_PULSE_EVERY_MS = 1400;

export interface TurnEarcons {
  /** The words heard so far, as the turn shows them. */
  words(words: string): void;
  /** Once per frame, with the turn's phase. */
  update(phase: TalkPhase, now: number): void;
}

export function turnEarcons(play: (earcon: Earcon) => void): TurnEarcons {
  let last: TalkPhase = "off";
  let spoke = false;
  let since = 0;
  let pulses = 0;
  return {
    words(words) {
      if (last === "listening" && words.trim()) spoke = true;
    },
    update(phase, now) {
      const was = last;
      last = phase;
      if (phase !== was) {
        if (was === "listening" && phase === "thinking" && spoke) play("heard");
        if (was === "thinking" && phase === "speaking") play("answer");
        if (phase === "listening") spoke = false;
        if (phase === "thinking") {
          since = now;
          pulses = 0;
        }
        return;
      }
      if (phase !== "thinking") return;
      if (now - since >= THINK_PULSE_AFTER_MS + pulses * THINK_PULSE_EVERY_MS) {
        pulses++;
        play("thinking");
      }
    },
  };
}
