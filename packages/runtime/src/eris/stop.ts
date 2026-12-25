/**
 * What starts and stops her on the person's word (ER-04, ER-05). "Stop Eris" (`desk.eris.stop`)
 * ends what she is doing from the palette or a key, wherever her turn's card is: a typed or spoken
 * turn stops in the core (`brain.stop`), a spoken one also stops listening and speaking, and with
 * nothing in flight it says so. The rail's Listening switch starts and ends hands-free use (ADR
 * 0444); the first time it turns on in a session, one line says what it means.
 */
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import type { Talk } from "./talk";
import type { Turns } from "./turn";

export const STOP = "desk.eris.stop";

/** Define the command; `stop` stops her turn and says whether there was one. */
export function defineStop(ctx: ShellCtx, stop: () => boolean): () => void {
  const { commands } = ctx.runtime;
  return (
    commands?.define(STOP, {
      title: () => erisText(ctx.store.get().lang, "stop.title"),
      owner: "desk",
      keywords: ["eris", "stop", "cancel", "halt", "에리스", "멈춰", "그만", "중지"],
      run: () => (stop() ? undefined : { said: erisText(ctx.store.get().lang, "stop.none") }),
    }) ?? (() => {})
  );
}

/** Stop the turn in the core and her spoken turn; true when either was in flight. */
export function stopAll(
  ctx: Pick<ShellCtx, "store">,
  talk: Pick<Talk, "phase" | "cancel">,
  turns: Pick<Turns, "stop">,
): boolean {
  // Kept listening between two lines is a spoken turn in flight, too (ADR 0711).
  const spoken = talk.phase !== "off" || ctx.store.get().keepListening;
  const stopped = turns.stop();
  if (spoken) endSpoken(ctx, talk);
  return stopped || spoken;
}

/**
 * End her spoken turn where it is. Stopping her ends hands-free use too, so the Listening switch
 * turns off and says what is so, instead of showing on while nothing listens; and kept listening.
 */
export function endSpoken(ctx: Pick<ShellCtx, "store">, talk: Pick<Talk, "cancel">): void {
  talk.cancel();
  const s = ctx.store.get();
  if (s.listening || s.keepListening) ctx.store.set({ listening: false, keepListening: false });
}

/**
 * Listening turned on starts hands-free use; turned off, it ends where it is. The first time it
 * turns on in this session, the desk says in one line what the switch does.
 */
export function watchListening(
  ctx: ShellCtx,
  talk: Pick<Talk, "phase" | "toggle" | "cancel">,
  wake: () => void,
): () => void {
  let told = false;
  return ctx.store.watch(
    (s) => s.listening && ctx.bridge.handsFree !== undefined,
    (on) => {
      wake();
      if (on && !told) {
        told = true;
        ctx.runtime.notify({ caller: "desk", title: ctx.tr("handsFreeOn"), level: "info" });
      }
      // Where the desk hears her name (ADR 0503), her name opens the turn, not the switch.
      if (on && talk.phase === "off" && !ctx.bridge.audio?.wake) talk.toggle(ctx.ticker.now());
      else if (!on && talk.phase !== "speaking") talk.cancel();
    },
  );
}
