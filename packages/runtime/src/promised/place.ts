/**
 * Where what is prepared in a call opens (ADR 0951): beside the call's window, never over it, with
 * the focus left where it was, as the person is talking. Only a window that was not there before is
 * placed; one the person already had stays as they put it.
 */
import type { ShellCtx } from "../shell/context";
import type { DeskState } from "../shell/state";
import type { Rect } from "../wm/types";

export interface Size {
  w: number;
  h: number;
}

const GAP = 26;
const EDGE = 16;
/** Below the desk's own bar, and above its dock. */
const TOP = 56;
const BOTTOM = 24;
/** A window smaller than this shows too little to be worth placing. */
const LEAST: Size = { w: 340, h: 180 };

const meets = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The parts of the screen the call leaves free: right, left, below and above it. */
function around(call: Rect, screen: Size): Rect[] {
  const bottom = screen.h - BOTTOM;
  const right = call.x + call.w + GAP;
  const below = call.y + call.h + GAP;
  const wide = screen.w - 2 * EDGE;
  return [
    { x: right, y: TOP, w: screen.w - EDGE - right, h: bottom - TOP },
    { x: EDGE, y: TOP, w: call.x - GAP - EDGE, h: bottom - TOP },
    { x: EDGE, y: below, w: wide, h: bottom - below },
    { x: EDGE, y: TOP, w: wide, h: call.y - GAP - TOP },
  ];
}

/**
 * Where a window of about `want` goes beside `call` without covering it or what is there in
 * `taken`: level with the call's top or below what was placed before, smaller where there is less
 * room. Undefined when no side has room for one.
 */
export function beside(
  call: Rect,
  screen: Size,
  want: Size,
  taken: readonly Rect[] = [],
): Rect | undefined {
  let best: Rect | undefined;
  for (const area of around(call, screen)) {
    if (area.w < LEAST.w || area.h < LEAST.h) continue;
    const w = Math.min(want.w, area.w);
    const mine = taken.filter((t) => meets(t, area));
    const level = Math.max(area.y, Math.min(call.y + GAP, area.y + area.h - want.h));
    const under = Math.max(level, ...mine.map((t) => t.y + t.h + EDGE));
    const left = area.y + area.h - under;
    // No room under the last one: over its lower corner, a step aside, so both are seen.
    const last = mine.at(-1);
    const y = left >= LEAST.h || !last ? under : Math.min(last.y + 48, area.y + area.h - LEAST.h);
    const x = left >= LEAST.h || !last ? area.x : Math.min(last.x + 48, area.x + area.w - w);
    const one = { x, y, w, h: Math.min(want.h, area.y + area.h - y) };
    if (!best || one.w * one.h > best.w * best.h) best = one;
  }
  return best && { x: round(best.x), y: round(best.y), w: round(best.w), h: round(best.h) };
}

const round = Math.round;

const windowsIn = (s: DeskState) => Object.values(s.wm.windows).flat();

export interface Beside {
  /** The window it opened in, when the desk has one. */
  window?: string;
  /** It was not there before: the desk opened it for this. */
  fresh: boolean;
}

type Ctx = Pick<ShellCtx, "store" | "runtime">;

/** Opens windows beside one call's: `call` is where its window lies over the desk, if it does. */
export function besideCall(ctx: Ctx, call: () => Rect | undefined) {
  const taken: Rect[] = [];
  const run = (id: string, args?: unknown) =>
    Promise.resolve(ctx.runtime.commands.run(id, args)).catch(() => undefined);

  const place = async (window: string, want: Size) => {
    const over = call();
    const desk = (await run("desk.windows.list")) as { screen?: Size } | undefined;
    const to = over && desk?.screen && beside(over, desk.screen, want, taken);
    if (!to) return;
    taken.push(to);
    await run("desk.windows.resize", { window, w: to.w, h: to.h });
    await run("desk.windows.move", { window, x: to.x, y: to.y });
  };

  /** Run `open`, which shows `app`; the focus goes back to the window that had it. */
  return async (app: string, want: Size, open: () => Promise<unknown>): Promise<Beside> => {
    const before = new Set(windowsIn(ctx.store.get()).map((w) => w.id));
    const focused = ctx.store.get().focused;
    await open();
    const s = ctx.store.get();
    const shown = windowsIn(s).filter((w) => w.app === app || w.id === app);
    const fresh = shown.find((w) => !before.has(w.id));
    if (fresh) await place(fresh.id, want);
    if (focused && ctx.store.get().focused !== focused)
      await run("desk.windows.focus", { window: focused });
    const window = (fresh ?? shown.at(-1))?.id;
    return { ...(window ? { window } : {}), fresh: fresh !== undefined };
  };
}
