/**
 * Her HUD while the screen is shared (ADR 0630): the shell's host shows nothing while
 * `showsOverApps` is false (sharing, with `desk.eris.attention.while-sharing` at `nothing`), and
 * what it was last asked to show comes back once that ends. The overlay marks follow the same rule
 * in the shell; progress lines (ADR 0670) are a row of her HUD, so they follow it here, and answer
 * cards are to read it too (ADR 0632). macOS 15.4 and later capture windows that ask to stay out of
 * captures, so hiding is the only sure way. The HUD itself (`eris/hud.ts`) is
 * unchanged: it talks to the veiled host as to any other.
 *
 * A brief (ADR 0631) is one line the veil shows on its own, as what came up while the person was
 * away: for `BRIEF_MS`, until it is closed, or until her HUD shows something else, whatever
 * Listening says. Nothing on it can be picked, and a close on it ends it without reaching her HUD.
 */
import type { HudAct, HudHost, HudView } from "../eris/hud";
import { type Attention, showsOverApps } from "./state";

/** How long a brief stays. */
export const BRIEF_MS = 12_000;

export interface VeilOptions {
  /** Her HUD is on (`desk.eris.hud`); a brief shows only then. */
  allowed?: () => boolean;
  lang?: () => string;
  clock?: { after(ms: number, callback: () => void): () => void };
}

export type VeiledHud = HudHost & {
  /** Show `line` on its own for a while; false when the HUD may not show now. */
  brief(line: string): boolean;
  dispose(): void;
};

const timers = {
  after(ms: number, callback: () => void) {
    const id = setTimeout(callback, ms);
    return () => clearTimeout(id);
  },
};

export function veilHud(host: HudHost, attention: Attention, options: VeilOptions = {}): VeiledHud {
  const clock = options.clock ?? timers;
  let last: HudView | null = null;
  let veiled = !showsOverApps(attention.now());
  let briefing: (() => void) | undefined;
  const endBrief = () => {
    briefing?.();
    briefing = undefined;
  };
  const off = attention.watch((state) => {
    if (showsOverApps(state) === !veiled) return;
    veiled = !showsOverApps(state);
    endBrief();
    host.show(veiled ? null : last);
  });
  return {
    show(view) {
      last = view;
      endBrief();
      if (!veiled) host.show(view);
    },
    acts: (listener) =>
      host.acts((act: HudAct) => {
        // A press on her opens the desk whatever the HUD shows (ADR 0832), and a line typed on it
        // or Listening turned on or off is never lost.
        if (!briefing || ["open", "say", "listen"].includes(act.act)) {
          listener(act);
          return;
        }
        if (act.act !== "close") return;
        endBrief();
        host.show(last);
      }),
    brief(line) {
      if (veiled || options.allowed?.() === false) return false;
      endBrief();
      const lang = options.lang?.() ?? "en";
      host.show({ ring: "done", heard: "", line, follow: 0, choices: [], lang });
      const cancel = clock.after(BRIEF_MS, () => {
        if (briefing !== stop) return;
        briefing = undefined;
        host.show(last);
      });
      const stop = () => cancel();
      briefing = stop;
      return true;
    },
    dispose: () => {
      endBrief();
      off();
    },
  };
}
