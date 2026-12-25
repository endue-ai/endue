/**
 * Her one voice on this desk (ADR 0773): every line she says goes the same way, the answer to a
 * spoken turn and the lines she says first alike (what she tells, briefs, reminds, asks, halts,
 * undoes, offers and walks through): through endue AI while the mode allows it and endue AI speaks
 * (ADR 0515), else as soul text only, never in the desk's own voice (ADR 0827). One set of voices
 * per desk, so a rest after endue AI said it does not speak for her holds for all of her lines and
 * her acks at once. They play as loud as `desk.eris.volume` says, loud unless chosen (ADR 0919).
 */
import { activeMode } from "../modes/profiles";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { erisVoices } from "./local-voice";
import type { Speech, TalkLang } from "./talk";
import { VOLUME_DB, VOLUME_SETTING, volumeOf } from "./voice-level";

/** What her voices need of the desk. */
type Desk = Pick<ShellCtx, "store" | "bridge" | "runtime">;

const desks = new WeakMap<Desk, ReturnType<typeof erisVoices>>();

/** Her voices on the desk of `ctx`: made once, on first use. */
export function herVoices(ctx: Desk): ReturnType<typeof erisVoices> {
  const made = desks.get(ctx);
  if (made) return made;
  const told = () =>
    ctx.runtime.notify({ caller: "desk", title: erisText(ctx.store.get().lang, "voice.cloudOn") });
  const voices = erisVoices(
    ctx.bridge.voice,
    () => activeMode(ctx.store.get())?.eris,
    told,
    ctx.bridge.audio?.out,
    ctx.bridge.storage,
    // Read at each clip: a change in Settings is heard from her next sentence on.
    () => VOLUME_DB[volumeOf(ctx.runtime.settings.get<unknown>(VOLUME_SETTING))],
  );
  desks.set(ctx, voices);
  return voices;
}

/** One line of hers said aloud in her voice on this desk: what a mount says unless given another. */
export function herVoice(ctx: Desk): (text: string, lang: TalkLang) => Speech | null {
  return (text, lang) => herVoices(ctx).aloud(text, lang);
}
