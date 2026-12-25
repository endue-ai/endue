/**
 * Her HUD over other apps on the desk (ADR 0604): what `Hud` shows goes to the shell's host while
 * Listening is on and `desk.eris.hud` is not off; hands-free use's numbered lists reach it and a
 * choice picked on it is heard as its number.
 * Her promises' timers and cards (ADR 0650) reach it from the desk's promise hub, and how many of
 * her teaching marks stay, with Clear, from the marks the desk counts (ADR 0787). In text only
 * (ADR 0788) her line stays long enough to read. While she works in an app behind the person's it
 * says so, with that window's picture while it is covered (ADR 0830). At rest it is her island
 * (ADR 0832): it says she rests, who works and how much of that has ended, or whose question
 * waits, from the desk's start on and whenever one of these changes. Every view carries how many
 * agents work and how many questions wait, and her gold as this page's theme has it (ADR 0846).
 * Her turn reaches the desk's own page too, for her seat, whatever Listening says (ADR 0871).
 * At rest the island also lists what goes on (`island-work.ts`) and whether Listening hears
 * (`ear-state.ts`); a line typed on it goes to her as the talk line's do, the desk left where it is.
 */
import { spokenLanguage } from "@endue-ai/bridge";
import { hubFor } from "../promise/hub";
import type { ShellCtx } from "../shell/context";
import { askButtons, choiceLine, pressedLine } from "./ask-press";
import { asksFor } from "./asks";
import { behindFor } from "./behind";
import { erisText } from "./copy";
import { turnFor } from "./desk-turn";
import { watchEar } from "./ear-state";
import { farFor } from "./far";
import { FOLLOW_UP_SETTING, followUpOf } from "./follow";
import { toggleListening } from "./hey";
import { HUD_SETTING, Hud } from "./hud";
import { ISLAND_SETTING, islandNow, plainColour } from "./island";
import { workNow } from "./island-work";
import { typeLine } from "./lines";
import { keptFor, UNMARK } from "./marks";
import { readPalette } from "./palette";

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
  const asks = asksFor(ctx.store);
  const turn = turnFor(ctx.store);
  const far = farFor(ctx.store);
  const allowed = () => ctx.runtime.settings.get<unknown>(HUD_SETTING) !== false;
  const ear = watchEar(ctx, () => hud.refresh());
  const hud: Hud = new Hud({
    host,
    on: () => ctx.store.get().listening && allowed(),
    lang,
    clock: ctx.ticker,
    hear: async (n) => ctx.bridge.handsFree?.hear(String(n), true, spokenLanguage(lang())),
    shown,
    windowMs: () => followUpOf(ctx.runtime.settings.get<unknown>(FOLLOW_UP_SETTING)) * 1000,
    promises,
    allowed,
    marks: () => kept.count(),
    unmark: () => void ctx.runtime.commands?.run(UNMARK).catch(() => {}),
    begin: () => ctx.bridge.foresee?.begin(),
    say: (text) => typeLine(ctx.store, text).catch(() => hud.said(ctx.tr("brainFailed"), true)),
    listen: () => void toggleListening(ctx),
    reading: () => ctx.store.get().answersInText === true,
    behind: () => {
      const seen = behind.view(ctx.ticker.now());
      if (!seen) return undefined;
      const text = erisText(lang(), "behind.working", { app: seen.app });
      return { text, ...(seen.picture ? { picture: seen.picture } : {}) };
    },
    island: {
      on: () => allowed() && ctx.runtime.settings.get<unknown>(ISLAND_SETTING) !== false,
      now: () => {
        const s = ctx.store.get();
        const going = workNow(s, ctx.tr, ctx.ticker.now());
        return { ...islandNow(s.lang, s, asks.list()), ...going };
      },
      ear: ear.now,
      tint: () => {
        const { gold, goldDeep } = readPalette();
        return { gold: plainColour(gold), deep: plainColour(goldDeep) };
      },
    },
    desk: (view) => turn.set(view),
    asking: () => askButtons(asks, lang()),
    far,
    answer: (id, yes) => pressedLine(asks, id, yes, lang()),
    choice: (n) => choiceLine(asks, n),
  });
  huds.set(ctx.store, hud);
  // Her island shows once the desk has started, when its settings are the person's own.
  let mounted = true;
  void (ctx.started ?? Promise.resolve()).then(() => {
    if (mounted) hud.refresh();
  });
  const offs = [
    ctx.store.watch(
      (s) => s.listening,
      () => hud.refresh(),
    ),
    ctx.runtime.settings.onChange((keys) => {
      if (keys.includes(HUD_SETTING) || keys.includes(ISLAND_SETTING)) hud.refresh();
    }),
    // A question coming to the front brings its buttons; one answered takes them away.
    asks.onFront(() => hud.refresh()),
    ctx.store.watch(
      (s) => [s.helpers, s.erisTasks, s.localSteps, s.lang],
      () => hud.refresh(),
    ),
    ear.dispose,
    ctx.bridge.handsFree?.onList?.((items) => hud.choices(items)),
    promises.watch(() => hud.promises()),
    kept.watch(() => hud.refresh()),
    behind.watch(() => hud.refresh()),
    far.watch(() => hud.refresh()),
  ];
  return {
    hud,
    dispose: () => {
      mounted = false;
      for (const off of offs) off?.();
      if (huds.get(ctx.store) === hud) huds.delete(ctx.store);
      hud.dispose();
    },
  };
}
