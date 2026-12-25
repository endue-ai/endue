/**
 * What her button is called and how she stands (Eris.ts): her name, then what she shows, says or
 * does; idle with something waiting on the person, the heads-up pose with how many (ADR 0502).
 */
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import type { ErisState } from "./states";
import type { TalkPhase } from "./talk";
import { waitingCount, waitingFor, waitingNow } from "./waiting";

/** What she does in a spoken turn, in words: listening or thinking, else nothing. */
export function doingOf(ctx: ShellCtx, phase: TalkPhase): string {
  if (phase === "listening") return ctx.tr("erisListening");
  return phase === "thinking" ? ctx.tr("erisThinking") : "";
}

/** Her pose: her own state while she works; idle with something waiting, heads-up. */
export function poseOf(ctx: Pick<ShellCtx, "store">): { state: ErisState; waiting: number } {
  const waiting = waitingNow(ctx.store).length;
  const state = ctx.store.get().eris.state;
  return { state: state === "idle" && waiting > 0 ? "heads-up" : state, waiting };
}

/** Wake her when what waits changes. */
export function watchWaiting(ctx: Pick<ShellCtx, "store">, wake: () => void): () => void {
  const offs = [waitingFor(ctx.store).onChange(wake), ctx.store.watch((s) => s.helpers, wake)];
  return () => {
    for (const off of offs) off();
  };
}

/** Her label: her name, then the warning she shows, how many wait and the line she says or does. */
export function labelOf(ctx: ShellCtx, state: ErisState, line: string): string {
  const { lang } = ctx.store.get();
  const alert =
    state === "heads-up" || state === "oops"
      ? erisText(lang, state === "oops" ? "status.critical" : "status.warning")
      : "";
  const count = waitingNow(ctx.store).length;
  const waits = count > 0 ? waitingCount(lang, count) : "";
  const label = [alert, waits, line].filter(Boolean).join(" · ");
  return label ? `${ctx.tr("erisLabel")}: ${label}` : ctx.tr("erisLabel");
}
