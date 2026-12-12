/**
 * Kept listening (ADR 0711). A click on Eris, or on the talk line's microphone, is one spoken line;
 * a long press keeps her ear open: she listens again after every line, with no name and no click,
 * and silence or a voice with no words passes without a line of hers (`talk.ts`). A press, short
 * or long, ends it, and so do "stop" or "rest" (`ends`, as the spoken grammar hears them), Escape
 * or Stop Eris, the rail's microphone and the screen locking. It is the store's `keepListening`, so
 * her figure and the microphone show it, and it never lasts past a restart. The first time it
 * turns on in a session, a line says how it ends. `desk.eris.keep` turns it on or off by keyboard;
 * a long press on her figure (`el`, which shows it as `data-kept`) does by pointer.
 */
import { earLock } from "../attention/ear";
import type { ShellCtx } from "../shell/context";
import { longPress } from "../shell/long-press";
import { erisText } from "./copy";
import type { Talk } from "./talk";
import type { Kept } from "./talk-types";

export const KEEP = "desk.eris.keep";

/** desk-spoken's Stop and Listen(Rest) rules, in the desk's six languages. */
const ENDS = [
  // ko
  "멈춰",
  "그만",
  "스톱",
  "쉬어",
  "에리스 쉬어",
  // en
  "stop",
  "eris rest",
  "go to sleep",
  // ja
  "止めて",
  "ストップ",
  "やめて",
  "休んで",
  "エリス休んで",
  // zh
  "停",
  "停止",
  "停下",
  "休息吧",
  "艾瑞斯休息",
  // fr
  "arrête",
  "arrête-toi",
  "repose-toi",
  "eris repose-toi",
  // de
  "stopp",
  "halt",
  "ruh dich aus",
  "eris ruh dich aus",
];

/** Lower case, with what only sets words apart taken out (desk-spoken's `normalize` and `same`). */
const plain = (text: string) =>
  text.toLowerCase().replace(/[\s.,!?;:'"“”‘’«»„「」、。，！？；：…-]+/g, "");
const ENDING = new Set(ENDS.map(plain));

export interface Keep extends Kept {
  /** A long press: on, or off. */
  toggle(): void;
  /** A press on her or the microphone ends it while it is on: true when it did. */
  press(): boolean;
  stop(): void;
}

type TalkNow = Pick<Talk, "phase" | "toggle" | "cancel">;

export function mountKeep(
  ctx: ShellCtx,
  el: HTMLElement,
  talk: () => TalkNow,
  wake: () => void,
): Keep {
  let told = false;
  /** Her turn ended it itself, so nothing needs cancelling. */
  let ending = false;
  const on = () => ctx.store.get().keepListening;
  const set = (keep: boolean) => {
    if (on() !== keep) ctx.store.set({ keepListening: keep });
  };
  const offStore = ctx.store.watch(
    (s) => s.keepListening,
    (keep) => {
      wake();
      el.toggleAttribute("data-kept", keep);
      const turn = talk();
      if (keep) {
        if (!told) {
          told = true;
          const title = erisText(ctx.store.get().lang, "keep.on");
          ctx.runtime.notify({ caller: "desk", title, level: "info" });
        }
        if (turn.phase === "off") turn.toggle(ctx.ticker.now());
        return;
      }
      // Turned off while she listens: that line is not heard. An answer under way still comes.
      if (!ending && (turn.phase === "listening" || turn.phase === "asking")) turn.cancel();
    },
  );
  // Her ear closes while the screen is locked or asleep (ADR 0631), and kept listening with it.
  const offLock = earLock(ctx.bridge.screen, ctx.attention)?.locked((locked) => {
    if (locked) set(false);
  });
  const toggle = () => set(!on());
  // Held still, a press on her keeps her listening, or stops; its click is swallowed.
  const offPress = longPress(el, toggle);
  const offCommand =
    ctx.runtime.commands?.define(KEEP, {
      title: () => erisText(ctx.store.get().lang, "keep.title"),
      owner: "desk",
      keywords: ["eris", "keep listening", "listen", "microphone", "에리스", "계속 듣기"],
      run: toggle,
    }) ?? (() => {});
  return {
    on,
    end() {
      ending = true;
      try {
        set(false);
      } finally {
        ending = false;
      }
    },
    ends: (words) => ENDING.has(plain(words)),
    toggle,
    press() {
      if (!on()) return false;
      set(false);
      return true;
    },
    stop() {
      offPress();
      offStore();
      offLock?.();
      offCommand();
    },
  };
}
