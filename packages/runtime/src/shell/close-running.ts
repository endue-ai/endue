/**
 * A window that closes while a terminal in it runs a program (ADR 1005). The desk used to ask
 * whether to end the program in the talk line, among what the person and Eris say, and the answer
 * in front ended it. Now nothing is asked and nothing ends: the window goes into the drawer with
 * its programs running, and a passing notice says so, with Bring back and End. End closes it from
 * the drawer: what could be saved in it is asked about as any close asks, its programs are not,
 * since the person just said they end. One tab of several that closes with a program running
 * leaves its window first, and goes there as a window of its own. A window out in an OS window of
 * its own has no drawer to go to and is asked about as before, and so is the desk as it quits.
 */
import { type ArrangeCopyKey, arrangeText } from "../arrange/copy";
import { type Buffer, runsProgram, windowOf } from "../buffers";
import { windowName } from "../islands/names";
import { tabApps, windowApps } from "../surface/placed";
import { tabsOf } from "../surface/tree";
import type { DrawerItem } from "../wm/types";
import { type Ctx, edit, stash, windowsOf } from "./actions";

/** How long the notice shows: long enough to read two short sentences and reach a button. */
export const AWAY_MS = 8000;
/** The commands its buttons run (`arrange/control.ts`, `arrange/away.ts`). */
export const BRING_BACK = "desk.windows.bring-back";
export const END_AWAY = "desk.windows.end-away";
/** The command that closes a buffer: run as the buffer's own app, it asks nothing (desk.buffers). */
const BUFFER_CLOSE = "desk.buffers.close";

type Running = Pick<Ctx, "runtime" | "store">;

const say = (ctx: Running, key: ArrangeCopyKey, vars?: Record<string, string | number>) =>
  arrangeText(ctx.store.get().lang, key, vars);

/** The programs that run in the windows of `apps` (their keys): terminal sessions at work. */
export function running(ctx: Running, apps: readonly string[]): Buffer[] {
  return ctx.runtime.buffers.list().filter((b) => apps.includes(windowOf(b)) && runsProgram(b));
}

/**
 * Tab `tab` of window `id` leaves it for a window of its own, as a drag out of the strip of tabs
 * does: the new window's id, or undefined when the window manager would not. A tab with a program
 * running goes into the drawer as that window, while the tabs beside it stay.
 */
export async function ownWindow(ctx: Ctx, id: string, tab: string): Promise<string | undefined> {
  const screen = ctx.store.get().wm.screen;
  const { w, h } = screen.w > 0 && screen.h > 0 ? screen : { w: 1440, h: 900 };
  // A drop on the window's own strip of tabs is no detach, and no strip holds both of two points
  // this far apart.
  for (const part of [0.85, 0.15]) {
    const at = { x: Math.round(w / 2), y: Math.round(h * part) };
    const [made] = await edit(ctx, { op: "detach-tab", window: id, tab, at });
    if (typeof made === "string") return made;
  }
  return undefined;
}

/** The one program's name when exactly one runs and its terminal named it; none otherwise. */
const named = (programs: readonly Buffer[]): string | undefined =>
  programs.length === 1 ? programs[0]?.work : undefined;

/**
 * Window `id` is closing. When a program runs in it, put it in the drawer instead and say so;
 * true once that is done, false when nothing runs in it or it is not a window of the desktop in
 * front, and the close goes on as any other.
 */
export async function putAwayRunning(ctx: Ctx, id: string): Promise<boolean> {
  const s = ctx.store.get();
  if (!windowsOf(s).some((p) => p.id === id)) return false;
  const programs = running(ctx, windowApps(s, id));
  if (programs.length === 0) return false;
  const window = windowName(ctx, id);
  await stash(ctx, id, window);
  // The drawer did not take it (a window the window manager would not put away): close as before.
  if (!awayItem(ctx, id)) return false;
  const program = named(programs);
  ctx.runtime.notify({
    caller: "desk",
    title: program
      ? say(ctx, "awayRunning", { window, program })
      : say(ctx, "awayRunningSome", { window }),
    actions: [
      { label: say(ctx, "takeOut"), command: BRING_BACK, args: { window: id } },
      { label: say(ctx, "endNow"), command: END_AWAY, args: { window: id } },
    ],
    passes: AWAY_MS,
  });
  return true;
}

/** The drawer's item that holds window `id`, when it is put away. */
function awayItem(ctx: Running, id: string): (DrawerItem & { placement: object }) | undefined {
  const item = ctx.store.get().drawer.find((d) => d.kind === "surface" && d.placement?.id === id);
  return item?.placement ? (item as DrawerItem & { placement: object }) : undefined;
}

/** Whether window `id` is in the drawer, as one that closed with a program running is. */
export const isAway = (ctx: Running, id: string): boolean => awayItem(ctx, id) !== undefined;

/** Whether tab `tab` is there, in whichever window it went with. */
export const isTabAway = (ctx: Running, tab: string): boolean =>
  ctx.store.get().drawer.some((d) => d.placement && tabsOf(d.placement).some((t) => t.id === tab));

/** The window in the drawer that was put there last and still runs a program, by id. */
export function lastAwayRunning(ctx: Running): string | undefined {
  const items = ctx.store.get().drawer.filter((d) => d.kind === "surface" && d.placement);
  return [...items]
    .sort((a, b) => b.at - a.at)
    .find((d) => d.placement && running(ctx, tabApps(d.placement)).length > 0)?.placement?.id;
}

/** The windows each desk (by its store) is ending now: a second press while one ends does nothing. */
const ending = new WeakMap<object, Set<string>>();

/**
 * End window `id` in the drawer: its programs end and it closes, without coming back into sight.
 * Unsaved changes in it are asked about first, as any close asks, and it stays in the drawer when
 * the person keeps them. Answers whether it closed; throws `notAway` for a window that is not there.
 */
export async function endAway(
  ctx: Ctx,
  id: string,
  unmount: (apps: unknown) => void,
): Promise<boolean> {
  const item = awayItem(ctx, id);
  if (!item?.placement) throw new Error(say(ctx, "notAway"));
  const busy = ending.get(ctx.store) ?? new Set<string>();
  ending.set(ctx.store, busy);
  if (busy.has(id)) return false;
  busy.add(id);
  try {
    const apps = [...new Set(tabApps(item.placement))];
    if (!(await ctx.runtime.buffers.mayGo("close", { apps, programs: "end" }))) return false;
    // Asked meanwhile: the person may have brought it back, and it is theirs again.
    const still = awayItem(ctx, id);
    if (!still) return false;
    // A window that only closes leaves what its apps started running in the core (ADR 0179), and
    // the terminal opened again would bring the programs back. They end as a session closed in
    // the terminal ends: it hears each one's buffer closed, already decided, and hangs it up.
    for (const program of running(ctx, apps)) {
      await ctx.runtime.commands.run(BUFFER_CLOSE, { id: program.id }, program.app).catch(() => {});
    }
    // One batch: the desk the window manager answers with never shows it back on a desktop.
    const [, released] = await edit(
      ctx,
      { op: "bring-back", item: still.id },
      { op: "close-window", id },
    );
    unmount(released);
    return true;
  } finally {
    busy.delete(id);
  }
}
