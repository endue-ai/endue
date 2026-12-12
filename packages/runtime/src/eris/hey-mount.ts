/**
 * Hey Eris in her figure (ADR 0503): the wake controller over the desk's bridge (`wake.ts`), her
 * spoken turn started on the capture her name woke, the lines that ask for her name while it is
 * learned, her shortcut held for push to talk, and the switch kept in `desk.eris.hey`. Settings ›
 * Eris voice turns Listening on or off and has her name learned again through `desk.eris.listen`
 * and `desk.eris.relearn`. A desk with no wake engine keeps hands-free listening as it was (ADR
 * 0444) and only gets push to talk.
 */
import { spokenLanguage } from "@endue-ai/bridge";
import { earLock } from "../attention/ear";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { followHey, LISTEN, RELEARN, toggleListening } from "./hey";
import { type Hold, pushToTalk } from "./push";
import type { Opened, Talk } from "./talk";
import { type MicScope, mountHey } from "./wake";
import { learnName } from "./wake-learn";

export interface HeyMount {
  /** Her turn's ear: the capture her name woke, else what `open` opens. */
  first(open: (signal: AbortSignal) => Promise<Opened>): (signal: AbortSignal) => Promise<Opened>;
  /** Eris's shortcut held. */
  readonly hold: Hold;
  stop(): void;
}

export function heyFor(ctx: ShellCtx, talk: () => Talk, wake: () => void): HeyMount {
  const hold = pushToTalk(
    {
      get phase() {
        return talk().phase;
      },
      toggle: (now) => talk().toggle(now),
    },
    () => ctx.ticker.now(),
  );
  const capture = ctx.bridge.audio?.capture;
  const word = ctx.bridge.audio?.wake;
  if (!capture || !word) return { first: (open) => open, hold, stop: () => {} };
  // The switch lasts across restarts where her name, not a click, opens her ear.
  const unfollow = followHey(ctx);
  const say = (title: string) => ctx.runtime.notify({ caller: "desk", title, level: "info" });
  const lang = () => ctx.store.get().lang;
  const hey = mountHey(
    {
      on: () => ctx.store.get().listening,
      resting: () => talk().phase === "off",
      mic: (): MicScope => {
        const s = ctx.store.get();
        const mode = s.modes.find((m) => m.manifest.id === s.modeId) ?? s.modes[0];
        return mode?.eris.scope.mic ?? "wake-word";
      },
      lang: () => spokenLanguage(lang()),
      capture,
      turn: () => {
        wake();
        talk().toggle(ctx.ticker.now());
      },
      learn: async () => {
        const learned = await learnName({
          capture,
          wake: word,
          ask: (n) => say(erisText(lang(), "hey.learn", { n })),
        });
        if (!learned) {
          say(erisText(lang(), "hey.unlearned"));
          ctx.store.set({ listening: false });
        }
        return learned;
      },
    },
    // Her ear closes while the screen is locked or asleep, as the shell or the core reads it.
    earLock(ctx.bridge.screen, ctx.attention),
  );
  const commands = ctx.runtime.commands;
  const offListen =
    commands?.define(LISTEN, {
      title: () => erisText(lang(), "listen.title"),
      owner: "desk",
      keywords: ["eris", "listen", "hey eris", "microphone", "에리스", "듣기"],
      run: () => toggleListening(ctx),
    }) ?? (() => {});
  // Forgotten, her name is learned again the next time Listening opens the wake capture.
  const offRelearn =
    commands?.define(RELEARN, {
      title: () => erisText(lang(), "hey.relearn"),
      owner: "desk",
      keywords: ["eris", "name", "wake word", "에리스", "이름"],
      run: async () => {
        await word.forget();
        ctx.store.set({ listening: false });
        hey.sync();
        await toggleListening(ctx);
      },
    }) ?? (() => {});
  return {
    first: (open) => async (signal) => hey.take() ?? open(signal),
    hold,
    stop: () => {
      offListen();
      offRelearn();
      unfollow();
      hey.stop();
    },
  };
}
