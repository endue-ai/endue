/**
 * The apps the windows of the desktop in front place wake (ADR 0070): an app that started asleep
 * has no surface until its first use, and a window showing nothing but apps the runtime does not
 * hold is not drawn (`shell/actions.ts`). A profile's window named after its surface shows the
 * app it names (`surface/views.ts`), so its app is placed too. A start opens what was open before
 * (ADR 0456): an app whose window was closed sleeps on, though a layout still places it. A profile
 * that places no window opens those that were open when it was last left.
 */
import { appOf } from "../instances";
import type { SurfacePlacement } from "../modes/types";
import { baseOf, layoutOf, modeOf, savedOf, windowsOf } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { openWindows } from "../shell/link";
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

/** The apps a placement's tabs show, wherever it is: on a desktop, out, or in the drawer. */
export const tabApps = (p: SurfacePlacement): string[] =>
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

const appsOf = (surfaces: SurfacePlacement[]): string[] => {
  const ids = surfaces.flatMap((p) => [
    p.app,
    ...tabsOf(p)
      .filter((leaf) => leaf.view.startsWith(VIEW))
      .map((leaf) => leaf.view.slice(VIEW.length)),
  ]);
  return [...new Set(ids)];
};

/** The apps the layout of the desktop in front places, each once. */
export const placedApps = (s: DeskState): string[] => appsOf(layoutOf(s).surfaces);

/** Whether the profile in force places a window on one of its desktops. */
function namesWindows(s: DeskState): boolean {
  const { desktop, desktops } = savedOf(modeOf(s), baseOf(s));
  return [desktop, ...Object.values(desktops)].some((l) => l.surfaces.length > 0);
}

/** What a session keeps of the windows that open by themselves. */
export interface SavedOpen {
  /** The apps a desktop places whose window was closed. */
  closed?: string[];
  /** The apps with a window when each profile was last left. */
  open?: Record<string, string[]>;
}

export interface WakePlaced {
  /** The start is over: wake what the windows come to place, and place now if no session came back. */
  now(): void;
  saved(): SavedOpen;
  restore(saved: SavedOpen): void;
  off(): void;
}

/** Wake what the windows place as the layout changes, once the start is over. */
export function wakePlaced(ctx: Pick<ShellCtx, "store" | "runtime">): WakePlaced {
  const { store, runtime } = ctx;
  let started = false;
  let restored = false;
  let mode = store.get().modeId;
  let arrived = false;
  let open = new Set<string>();
  const closed = new Set<string>();
  const last = new Map<string, string[]>();
  const wake = (ids: string[]) => {
    if (!started) return;
    for (const id of ids) if (!closed.has(id)) runtime.apps?.wake(id);
  };
  const offs = [
    // After the change that placed them: opening a surface changes the store again (it is adopted).
    store.watch(placedApps, (ids) => queueMicrotask(() => wake(ids))),
    store.watch(
      (s) => s.adopted.map((a) => a.id),
      (ids) => {
        for (const id of open) if (!ids.includes(id)) closed.add(id);
        for (const id of ids) closed.delete(id);
        open = new Set(ids);
      },
    ),
    store.watch(
      (s) => s.modeId,
      (id) => {
        if (started) last.set(mode, [...new Set(openWindows(store.get()).shows.map(appOf))]);
        arrived = started;
        mode = id;
        closed.clear();
      },
    ),
    // Once the switch has turned its apps on and off.
    runtime.profiles?.onChange(() =>
      queueMicrotask(() => {
        const s = store.get();
        const ids = last.get(s.modeId);
        if (arrived && ids && !namesWindows(s)) void runtime.apps?.open?.(ids);
        arrived = false;
      }),
    ),
  ];
  return {
    now() {
      started = true;
      if (!restored) wake(placedApps(store.get()));
    },
    saved() {
      const placed = appsOf(Object.values(store.get().wm.layouts).flatMap((l) => l.surfaces));
      const shut = [...closed].filter((id) => placed.includes(id));
      return {
        ...(shut.length > 0 ? { closed: shut } : {}),
        ...(last.size > 0 ? { open: Object.fromEntries(last) } : {}),
      };
    },
    restore(saved) {
      restored = true;
      const ids = (value: unknown) =>
        Array.isArray(value) ? value.filter((id) => typeof id === "string") : [];
      for (const id of ids(saved.closed)) closed.add(id);
      for (const [profile, apps] of Object.entries(saved.open ?? {})) last.set(profile, ids(apps));
    },
    off() {
      for (const off of offs) off?.();
    },
  };
}
