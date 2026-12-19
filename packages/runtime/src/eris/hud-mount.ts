/**
 * Her HUD over other apps on the desk (ADR 0604): what `Hud` shows goes to the shell's host while
 * Listening is on and `desk.eris.hud` is not off; hands-free use's numbered lists reach it, a choice
 * picked on it is heard as its number, and `desk.eris.hud.reset` puts it back at the top centre.
 * Her promises' timers and cards (ADR 0650) reach it from the desk's promise hub, and how many of
 * her teaching marks stay, with Clear, from the marks the desk counts (ADR 0787). In text only
 * (ADR 0788) her line stays long enough to read. While she works in an app behind the person's it
 * says so, with that window's picture while it is covered (ADR 0830).
 */
import { spokenLanguage } from "@endue-ai/bridge";
import { hubFor } from "../promise/hub";
import type { ShellCtx } from "../shell/context";
import { behindFor } from "./behind";
import { erisText } from "./copy";
import { FOLLOW_UP_SETTING, followUpOf } from "./follow";
import { HUD_RESET, HUD_SETTING, Hud } from "./hud";
import { keptFor, UNMARK } from "./marks";

export { withHud } from "./hud";

import type { HandsFreeHeard } from "./talk-types";

type Mark = NonNullable<HandsFreeHeard["mark"]>;

const huds = new WeakMap<object, Hud>();
/** The HUD of the desk with `store`, once Eris mounted it: her questions show there (ADR 0621). */
export const hudFor = (store: object): Hud | undefined => huds.get(store);

/** The HUD of the desk in `ctx`; `shown` shows what a picked choice ended with. */
export function mountHud(
  ctx: ShellCtx,
  shown: (line: string, mark: Mark) => void,
): { hud: Hud; dispose(): void } {
  const lang = () => ctx.store.get().lang;
  const host = ctx.bridge.hud;
  const promises = hubFor(ctx.store);
  const kept = keptFor(ctx.store);
  const behind = behindFor(ctx.store);
  const hud = new Hud({
    host,
    on: () => ctx.store.get().listening && ctx.runtime.settings.get<unknown>(HUD_SETTING) !== false,
    lang,
    clock: ctx.ticker,
    hear: async (n) => ctx.bridge.handsFree?.hear(String(n), true, spokenLanguage(lang())),
    shown,
    windowMs: () => followUpOf(ctx.runtime.settings.get<unknown>(FOLLOW_UP_SETTING)) * 1000,
    promises,
    allowed: () => ctx.runtime.settings.get<unknown>(HUD_SETTING) !== false,
    marks: () => kept.count(),
    unmark: () => void ctx.runtime.commands?.run(UNMARK).catch(() => {}),
    reading: () => ctx.store.get().answersInText === true,
    behind: () => {
      const seen = behind.view(ctx.ticker.now());
      if (!seen) return undefined;
      const text = erisText(lang(), "behind.working", { app: seen.app });
      return { text, ...(seen.picture ? { picture: seen.picture } : {}) };
    },
  });
  huds.set(ctx.store, hud);
  const offs = [
    ctx.store.watch(
      (s) => s.listening,
      () => hud.refresh(),
    ),
    ctx.runtime.settings.onChange((keys) => {
      if (keys.includes(HUD_SETTING)) hud.refresh();
    }),
    ctx.bridge.handsFree?.onList?.((items) => hud.choices(items)),
    promises.watch(() => hud.promises()),
    kept.watch(() => hud.refresh()),
    behind.watch(() => hud.refresh()),
    host &&
      ctx.runtime.commands?.define(HUD_RESET, {
        title: () => erisText(lang(), "hud.reset"),
        owner: "desk",
        keywords: ["eris", "hud", "position", "top", "에리스", "위치", "처음"],
        run: () => host.reset(),
      }),
  ];
  return {
    hud,
    dispose: () => {
      for (const off of offs) off?.();
      if (huds.get(ctx.store) === hud) huds.delete(ctx.store);
      hud.dispose();
    },
  };
}
