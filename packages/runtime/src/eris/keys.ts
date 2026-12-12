/**
 * Her figure's keys: Enter or Space talks to her, Escape ends her spoken turn (a turn she is
 * thinking about stops in the core too), and the arrow keys move her eight pixels.
 */
import { moveEris } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { listen } from "../shell/dom";
import { endSpoken } from "./stop";
import type { Talk } from "./talk";
import type { Turns } from "./turn";

export interface KeysDeps {
  talk: Pick<Talk, "phase" | "cancel">;
  turns: Pick<Turns, "stop">;
  /** A word to her from her own button. */
  toHer(): void;
  position(): { x: number; y: number };
  wake(): void;
}

export function erisKeys(el: HTMLElement, ctx: ShellCtx, deps: KeysDeps): () => void {
  const { talk } = deps;
  return listen(el, "keydown", (e) => {
    deps.wake();
    const k = e as KeyboardEvent;
    if (k.key === "Enter" || k.key === " ") {
      k.preventDefault();
      deps.toHer();
      return;
    }
    if (k.key === "Escape" && talk.phase !== "off") {
      k.preventDefault();
      k.stopPropagation();
      if (talk.phase === "thinking") deps.turns.stop();
      endSpoken(ctx, talk);
      return;
    }
    const step = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[
      k.key
    ];
    if (!step) return;
    k.preventDefault();
    const p = deps.position();
    moveEris(ctx, { x: p.x + (step[0] ?? 0), y: p.y + (step[1] ?? 0) });
  });
}
