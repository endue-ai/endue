/**
 * What the desk knows of the room when Eris would speak first (ADR 0629): the feed's signals from
 * do-not-disturb, a locked screen, her own state, the talk line and the attention state the core
 * tells (ADR 0630: a meeting, a shared screen, a presentation, the person speaking or typing in a
 * burst, focus; ADR 0631: away, which holds like a locked screen); and whether what she says may carry private content aloud, which it may only
 * into headphones or when Settings allows it on speakers.
 */
import type { AttentionSignal, NotifyLevel } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import type { Signals } from "./moment";

const DND = "desk.notify.dnd";
const DND_ALLOWS = "desk.notify.dnd-allows";
export const CONTENT_ON_SPEAKERS = "desk.eris.feed.content-on-speakers";

type Ctx = Pick<ShellCtx, "store" | "runtime" | "attention">;

/** The settings whose change may change the moment. */
export const roomKey = (key: string): boolean => key === DND || key === DND_ALLOWS;

/** The moment as the desk knows it now. */
export function signalsOf(ctx: Ctx, locked: boolean): Signals {
  const settings = ctx.runtime.settings;
  const state = ctx.store.get();
  const holds = (signal: AttentionSignal) => ctx.attention?.holds(signal) === true;
  return {
    dnd: {
      on: settings.get<boolean>(DND, false) === true || holds("focus"),
      allows: settings.get<NotifyLevel[]>(DND_ALLOWS, ["error"]) ?? [],
    },
    locked: locked || holds("away"),
    busy: ["listening", "thinking"].includes(state.eris.state) || holds("speaking"),
    writing: (state.composer.open && state.composer.text.trim() !== "") || holds("typing"),
    meeting: holds("meeting"),
    sharing: holds("sharing"),
    presenting: holds("presenting"),
  };
}

/** Whether her voice may carry private content now: into headphones, or as Settings allows. */
export function contentAloud(ctx: Ctx): boolean {
  if (ctx.runtime.settings.get<unknown>(CONTENT_ON_SPEAKERS) === true) return true;
  // JV-11b (#1312) tells where the sound goes; until it does, it goes to speakers.
  const output = (ctx.attention?.now() as { output?: unknown } | undefined)?.output;
  return output === "headphones";
}

/** Whether the person is away (ADR 0631): what she would say waits, to be caught up in one line. */
export const awayNow = (ctx: Pick<ShellCtx, "attention">): boolean =>
  ctx.attention?.holds("away") === true;

/** Hear the room change; answers what stops it. */
export function watchRoom(ctx: Pick<ShellCtx, "attention">, changed: () => void): () => void {
  return ctx.attention?.watch(() => changed()) ?? (() => {});
}
