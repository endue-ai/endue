/**
 * Push to talk (ADR 0503): while Eris's shortcut is held she listens, without her name and whether
 * Hey Eris is on or not; letting it go ends the line, and she answers what was said. The shell
 * sends the press and the release as `desk.eris.summon` with `hold: "down"` and `hold: "up"`. While
 * a line of hers thinks it works too (ADR 0770): that line goes on, its answer comes later (ADR 0728).
 */
import type { Talk } from "./talk";

export interface Hold {
  down(): void;
  up(): void;
}

export function pushToTalk(talk: Pick<Talk, "phase" | "toggle">, now: () => number): Hold {
  let held = false;
  return {
    down() {
      if (held || (talk.phase !== "off" && talk.phase !== "thinking")) return;
      held = true;
      talk.toggle(now());
    },
    up() {
      if (!held) return;
      held = false;
      // Still listening, or still asking for the microphone: the line ends here.
      if (talk.phase === "listening") talk.toggle(now());
    },
  };
}
