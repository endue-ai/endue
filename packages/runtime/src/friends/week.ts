/**
 * The free times in the desk's own Calendar (ADR 0963): the week they are in, with each stretch as
 * a dashed place in her gold, the others fading once one is chosen, until the people are asked. The
 * person sees what is told of their days while it is told. Their window stays where they put it, and the focus where
 * it was; a window opened for this goes again a while after, unless they are in it.
 */
import { besideCall } from "../promised/place";
import type { ShellCtx } from "../shell/context";
import { type Span, wired } from "./windows";

const CALENDAR = "endue.calendar";
const SHOW = `${CALENDAR}.show`;
export const FREE = `${CALENDAR}.free`;
const SIZE = { w: 760, h: 560 };
/** What was made is seen this long in a window opened for it. */
export const STAYS_MS = 8000;

type Ctx = Pick<ShellCtx, "store" | "runtime" | "ticker">;

export interface Week {
  /** Show `free`; `open` the Calendar for it where it is not open yet. */
  show(free: readonly Span[], open: boolean): Promise<void>;
  /** One of them was chosen. */
  choose(time: Span): void;
  /** The people are asked about it now: the marks go, the Calendar stays for what comes of it. */
  away(): void;
  /** It is made, or it is not. */
  clear(): void;
}

const dateOf = (at: number) => {
  const day = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
};

export function weekOf(ctx: Ctx): Week {
  const { commands } = ctx.runtime;
  const beside = besideCall(ctx, () => undefined);
  let shown: readonly Span[] = [];
  let fresh: string | undefined;
  const run = (id: string, args: unknown) =>
    Promise.resolve(commands.run(id, args)).catch(() => undefined);
  const draw = (chosen?: Span) =>
    run(FREE, { times: shown.map(wired), ...(chosen ? { chosen: wired(chosen) } : {}) });
  const isOpen = () =>
    Object.values(ctx.store.get().wm.windows)
      .flat()
      .some((w) => w.app === CALENDAR || w.id === CALENDAR);
  const away = () => {
    if (shown.length === 0) return;
    shown = [];
    void draw();
  };
  return {
    show: async (free, open) => {
      const [first] = free;
      if (!first || !commands.has(FREE) || (!open && !isOpen())) return;
      shown = free;
      const place = await beside(CALENDAR, SIZE, () => run("desk.apps.open", { app: CALENDAR }));
      if (place.fresh) fresh = place.window;
      // It was made or given up while the window opened.
      if (shown !== free) return;
      await run(SHOW, { date: dateOf(first.start), view: "week" });
      await draw();
    },
    choose: (time) => {
      if (shown.length > 0) void draw(time);
    },
    away,
    clear: () => {
      away();
      const window = fresh;
      fresh = undefined;
      if (!window) return;
      ctx.ticker.after(STAYS_MS, () => {
        if (ctx.store.get().focused !== window) void run("desk.windows.close", { window });
      });
    },
  };
}
