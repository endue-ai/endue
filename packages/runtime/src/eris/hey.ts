/**
 * The rail's Listening button (Hey Eris). It says she listens only once the person allows the
 * microphone (issue 161, finding 11): a press asks first and the button stays off while the
 * question is open, and after a no; one question at a time. Turning it off asks nothing. Where the
 * desk has a wake engine (ADR 0503) it asks for the microphone with the wake word. The switch is the
 * `desk.eris.hey` setting, off by default, so it lasts across restarts (`followHey`).
 */
import type { ShellCtx } from "../shell/context";

export const HEY_SETTING = "desk.eris.hey";
/** Listening on or off, as the rail's button; defined where the desk hears her name. */
export const LISTEN = "desk.eris.listen";
/** Her name forgotten and learned again from three sayings; defined where the desk hears it. */
export const RELEARN = "desk.eris.relearn";

/** The desks whose microphone question is open now. */
const asking = new WeakSet<ShellCtx>();

export async function toggleListening(ctx: ShellCtx): Promise<void> {
  if (ctx.store.get().listening) {
    ctx.store.set({ listening: false });
    return;
  }
  if (asking.has(ctx)) return;
  asking.add(ctx);
  try {
    const scope = ctx.bridge.audio?.wake ? "mic.wake" : "mic";
    const granted = await ctx.bridge.perm.request(scope).catch(() => false);
    if (granted) ctx.store.set({ listening: true });
  } finally {
    asking.delete(ctx);
  }
}

/**
 * Listening follows `desk.eris.hey`: read at start, kept when the switch (or anything that stops
 * her) changes it, and changed when the settings window does. Returns what stops it.
 */
export function followHey(ctx: Pick<ShellCtx, "store" | "runtime">): () => void {
  const { settings } = ctx.runtime;
  const saved = () => settings.get<unknown>(HEY_SETTING, false) === true;
  if (saved() !== ctx.store.get().listening) ctx.store.set({ listening: saved() });
  const offStore = ctx.store.watch(
    (s) => s.listening,
    (on) => {
      if (on !== saved()) settings.set(HEY_SETTING, on);
    },
  );
  const offSettings = settings.onChange((keys) => {
    if (keys.includes(HEY_SETTING) && saved() !== ctx.store.get().listening)
      ctx.store.set({ listening: saved() });
  });
  return () => {
    offStore();
    offSettings();
  };
}
