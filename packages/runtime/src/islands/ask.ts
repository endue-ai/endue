/**
 * Her question before she closes anything (ADR 0802, `desk.islands.closing` `ask`). Once a line of
 * her work ended and windows of its island wait for the person's word, she asks once, in one
 * line, whether to close them; the answer is given in words like her other offers (ADR 0625):
 * yes closes them, anything else leaves them, and the island's card keeps its button. One
 * question per line of work.
 */

import { herVoice } from "../eris/her-voice";
import { mannerOf } from "../eris/manner";
import { voiceIf } from "../eris/mouth";
import { OFFER_MS, offersFor } from "../eris/offer";
import { lineOf } from "../eris/task-lines";
import { isOpen } from "../eris/tasks";
import type { ShellCtx } from "../shell/context";
import { closeSpare } from "./close";
import { islandsText } from "./copy";

export interface AskOptions {
  /** Say a line aloud (her voice on this desk by default); called only while her voice is on. */
  speak?: Parameters<typeof voiceIf>[1];
}

/** Ask once per ended line whose windows wait; returns its end. */
export function mountClosingAsk(ctx: ShellCtx, options: AskOptions = {}): () => void {
  const { store } = ctx;
  const asked = new Set<number>();
  const aloud = voiceIf(() => mannerOf(store.get()).voice, options.speak ?? herVoice(ctx));

  const look = (): void => {
    const s = store.get();
    const open = new Set(s.erisTasks.filter(isOpen).map(lineOf));
    const lines = new Set(s.erisTasks.map(lineOf));
    for (const line of asked) if (!lines.has(line)) asked.delete(line);
    const waiting = new Map<number, number>();
    for (const id of s.islands.spare) {
      const line = s.islands.owned[id]?.line;
      if (line !== undefined) waiting.set(line, (waiting.get(line) ?? 0) + 1);
    }
    for (const [line, n] of waiting) {
      if (open.has(line) || asked.has(line)) continue;
      asked.add(line);
      const text = islandsText(s.lang, n === 1 ? "askCloseOne" : "askCloseMany", { n });
      ctx.eris.say(text);
      aloud(text, s.lang);
      offersFor(store).ask({
        id: `islands.close.${line}`,
        until: ctx.wall() + OFFER_MS,
        yes: () => closeSpare(ctx, line),
      });
    }
  };

  const off = store.watch((s) => [s.islands.spare, s.erisTasks], look);
  look();
  return off;
}
