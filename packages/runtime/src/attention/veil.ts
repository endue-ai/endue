/**
 * Her HUD while the screen is shared (ADR 0630): the shell's host shows nothing while the attention
 * state says `hud: false` (sharing, with `desk.eris.attention.while-sharing` at `nothing`), and what
 * it was last asked to show comes back once that ends. macOS 15.4 and later capture windows that ask
 * to stay out of captures, so hiding is the only sure way. The HUD itself (`eris/hud.ts`) is
 * unchanged: it talks to the veiled host as to any other.
 */
import type { HudHost, HudView } from "../eris/hud";
import type { Attention } from "./state";

export function veilHud(host: HudHost, attention: Attention): HudHost & { dispose(): void } {
  let last: HudView | null = null;
  let veiled = !attention.now().hud;
  const off = attention.watch((state) => {
    if (state.hud === !veiled) return;
    veiled = !state.hud;
    host.show(veiled ? null : last);
  });
  return {
    show(view) {
      last = view;
      if (!veiled) host.show(view);
    },
    reset: () => host.reset(),
    acts: (listener) => host.acts(listener),
    dispose: off,
  };
}
