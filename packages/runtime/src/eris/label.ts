/** What her button is called (Eris.ts): her name, then what she shows, says or does. */
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import type { ErisState } from "./states";
import type { TalkPhase } from "./talk";

/** What she does in a spoken turn, in words: listening or thinking, else nothing. */
export function doingOf(ctx: ShellCtx, phase: TalkPhase): string {
  if (phase === "listening") return ctx.tr("erisListening");
  return phase === "thinking" ? ctx.tr("erisThinking") : "";
}

/** Her label: her name, then the warning she shows and the line she says or does. */
export function labelOf(ctx: ShellCtx, state: ErisState, line: string): string {
  const alert =
    state === "heads-up" || state === "oops"
      ? erisText(ctx.store.get().lang, state === "oops" ? "status.critical" : "status.warning")
      : "";
  const label = [alert, line].filter(Boolean).join(" · ");
  return label ? `${ctx.tr("erisLabel")}: ${label}` : ctx.tr("erisLabel");
}
