/**
 * Hey Eris in her figure (ADR 0503): the wake controller over the desk's bridge (`wake.ts`), her
 * spoken turn started on the capture her name woke, the lines that ask for her name while it is
 * learned, her shortcut held for push to talk, and the switch kept in `desk.eris.hey`. Settings ›
 * Eris voice turns Listening on or off and has her name learned again through `desk.eris.listen`
 * and `desk.eris.relearn`. A desk with no wake engine keeps hands-free listening as it was (ADR
 * 0444) and only gets push to talk. A wake by her name is counted (`wake.heard`, ADR 0666), and so
 * is one whose line heard no words (`wake.false`); `talk` makes her spoken turn with the rest of
 * its counts (`metrics/eris.ts`), her line's end heard by the line-end model where it is in use
 * (`line-end-model.ts`, ADR 0880).
 */
import { spokenLanguage } from "@endue-ai/bridge";
import { earLock } from "../attention/ear";
import { countMetric } from "../metrics/count";
import { countTalk } from "../metrics/eris";
import type { ShellCtx } from "../shell/context";
import { pausing } from "./behind";
import { erisText } from "./copy";
import { Foresight } from "./foresee";
import { followHey, LISTEN, RELEARN, toggleListening } from "./hey";
import { mountLineEndModel } from "./line-end-model";
import { type Hold, pushToTalk } from "./push";
import { type Opened, Talk, type TalkDeps } from "./talk";
import { activeWorker } from "./task-results";
import { type TurnHost, TurnSight } from "./turn-sight";
import { type MicScope, mountHey } from "./wake";
import { learnName } from "./wake-learn";

export interface HeyMount {
  /** Her turn's ear: the capture her name woke, else what `open` opens. */
  first(open: (signal: AbortSignal) => Promise<Opened>): (signal: AbortSignal) => Promise<Opened>;
  /** Eris's shortcut held. */
  readonly hold: Hold;
  /** Her talk's deps, counted: a wake whose line heard no words is false (ADR 0666). */
  counted(deps: TalkDeps): TalkDeps;
  /** Her spoken turn, on `counted` deps, her line read as it is said where the desk can. */
  talk(deps: TalkDeps): Talk;
  stop(): void;
}

/**
 * `deps` with the desk's reading of the line while it is said (ADR 0800), where it offers one, its
 * hearing of the line's end by the line-end model (ADR 0880), where it has one, and an answer that
 * waits for the person to pause typing after work behind them (ADR 0830).
 */
const foreseeing = (ctx: ShellCtx, deps: TalkDeps, heard?: TurnHost): TalkDeps => {
  const host = ctx.bridge.foresee;
  const paused = pausing(deps, ctx.store, ctx.attention, ctx.ticker);
  return {
    ...paused,
    ...(host ? { foresight: new Foresight(host) } : {}),
    ...(heard ? { turns: new TurnSight(heard) } : {}),
  };
};

export function heyFor(ctx: ShellCtx, talk: () => Talk, wake: () => void): HeyMount {
  const hold = pushToTalk(
    {
      get phase() {
        return talk().phase;
      },
      toggle: (now) => talk().toggle(now),
    },
    () => ctx.ticker.now(),
    () => ctx.store.get().helpers.some(activeWorker),
  );
  const capture = ctx.bridge.audio?.capture;
  const word = ctx.bridge.audio?.wake;
  const lineEnd = mountLineEndModel(ctx);
  if (!capture || !word) {
    const counted = (deps: TalkDeps) => countTalk(ctx, deps);
    return {
      first: (open) => open,
      hold,
      counted,
      talk: (d) => new Talk(foreseeing(ctx, counted(d), lineEnd.host)),
      stop: lineEnd.stop,
    };
  }
  /** Whether her name opened the ear the turn listens through. */
  let woken = false;
  // The switch lasts across restarts where her name, not a click, opens her ear.
  const unfollow = followHey(ctx);
  const say = (title: string) => ctx.runtime.notify({ caller: "desk", title, level: "info" });
  const lang = () => ctx.store.get().lang;
  const hey = mountHey(
    {
      on: () => ctx.store.get().listening,
      // Her name opens her ear while a line of hers thinks too: it goes on (ADR 0728).
      resting: () => talk().phase === "off" || talk().phase === "thinking",
      mic: (): MicScope => {
        const s = ctx.store.get();
        const mode = s.modes.find((m) => m.manifest.id === s.modeId) ?? s.modes[0];
        return mode?.eris.scope.mic ?? "wake-word";
      },
      lang: () => spokenLanguage(lang()),
      capture,
      turn: () => {
        // Her name inside a line she already hears (an aside, ADR 0770) starts no new one.
        if (talk().phase === "listening")
          return void hey
            .take()
            ?.close()
            .catch(() => {});
        countMetric(ctx, "wake.heard");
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
  const counted = (deps: TalkDeps): TalkDeps =>
    countTalk(ctx, {
      ...deps,
      hearing: (words, final) => {
        if (final && woken && !words) countMetric(ctx, "wake.false");
        if (final) woken = false;
        deps.hearing(words, final);
      },
    });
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
    first: (open) => async (signal) => {
      const ear = hey.take();
      woken = ear !== undefined;
      return ear ?? open(signal);
    },
    hold,
    counted,
    talk: (deps) => new Talk(foreseeing(ctx, counted(deps), lineEnd.host)),
    stop: () => {
      lineEnd.stop();
      offListen();
      offRelearn();
      unfollow();
      hey.stop();
    },
  };
}
