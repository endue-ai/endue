/**
 * The apps the windows of the desktop in front place wake (ADR 0070): an app that started asleep
 * has no surface until its first use, and a window showing nothing but apps the runtime does not
 * hold is not drawn (`shell/actions.ts`). A profile's window named after its surface shows the
 * app it names (`surface/views.ts`), so its app is placed too.
 */
import type { SurfacePlacement } from "../modes/types";
import { layoutOf, windowsOf } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import type { DeskState } from "../shell/state";
import { shownTab, tabsOf } from "./tree";

const VIEW = "app:";

/** The windows out of the canvas, in OS windows of their own (issue 235), on every desktop. */
export function outWindows(s: DeskState): SurfacePlacement[] {
  return Object.values(s.wm.layouts).flatMap((l) => l.surfaces.filter((p) => p.out));
}

/**
 * The apps window `id` of the desktop in front, or out of the canvas, shows, each once: what
 * closing it unmounts (desk-wm's `apps_of`). A pane named after its window shows the window's
 * app (`resolveView` in `views.ts`); one the runtime does not hold has no buffers, so it may be
 * named either way.
 */
export function windowApps(s: DeskState, id: string): string[] {
  const p = windowsOf(s).find((w) => w.id === id) ?? outWindows(s).find((w) => w.id === id);
  if (!p) return [];
  return [...new Set(tabApps(p))];
}

const tabApps = (p: SurfacePlacement): string[] =>
  tabsOf(p).flatMap(({ view }) => {
    if (view === p.id && p.app) return [p.app];
    return view.startsWith(VIEW) ? [view.slice(VIEW.length)] : [];
  });

/**
 * The apps' windows that the desk's windows other than `id` have as tabs, on every desktop and in
 * the drawer. One may be closed: it comes back there (desk-wm's `held_elsewhere`).
 */
export function heldElsewhere(s: DeskState, id: string): Set<string> {
  const placed = Object.values(s.wm.layouts).flatMap((l) => l.surfaces);
  const all = [...placed, ...s.drawer.flatMap((d) => d.placement ?? [])];
  return new Set(all.filter((p) => p.id !== id).flatMap(tabApps));
}

/**
 * The app whose window the tab window `id` shows is (ADR 0270), on the desktop in front or out
 * of the canvas: the page an OS window of it shows (issue 235). None for a view of the shell's own.
 */
export function shownApp(s: DeskState, id: string): string | undefined {
  const p = windowsOf(s).find((w) => w.id === id) ?? outWindows(s).find((w) => w.id === id);
  if (!p) return undefined;
  const { view } = shownTab(p);
  if (view === p.id && p.app) return p.app;
  return view.startsWith(VIEW) ? view.slice(VIEW.length) : undefined;
}

/** The apps the layout of the desktop in front places, each once. */
export function placedApps(s: DeskState): string[] {
  const ids = layoutOf(s).surfaces.flatMap((p) => [
    p.app,
    ...tabsOf(p)
      .filter((leaf) => leaf.view.startsWith(VIEW))
      .map((leaf) => leaf.view.slice(VIEW.length)),
  ]);
  return [...new Set(ids)];
}

/** Wake what the windows place as the layout changes; `now` wakes what they place already. */
export function wakePlaced(ctx: Pick<ShellCtx, "store" | "runtime">): {
  now(): void;
  off(): void;
} {
  const wake = (ids: string[]) => {
    for (const id of ids) ctx.runtime.apps?.wake(id);
  };
  // After the change that placed them: opening a surface changes the store again (it is adopted).
  const off = ctx.store.watch(placedApps, (ids) => queueMicrotask(() => wake(ids)));
  return { now: () => wake(placedApps(ctx.store.get())), off };
}
