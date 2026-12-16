/**
 * The selection moved as one (ADR 0565). A press on a selected window's title bar, or on a
 * selected profile while windows are selected too, grabs the window manager's `group`: it moves
 * the grabbed window and the other selected ones by the same distance on screen (crates/desk-wm,
 * `gesture/group.rs`) and tells the page where it holds the grabbed one (`HeldWindows`). From that
 * the page reads how far the selection has moved, so the profiles and the rings go with it. After
 * the drop the distance stays until the desk the window manager publishes says where the grabbed
 * window landed; with no desk soon after (Escape put it back) it goes.
 */
import type { SurfacePlacement } from "../modes/types";
import { desktopId } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import type { DeskState } from "../shell/state";
import type { Grab } from "../wm/host";
import type { Rect } from "../wm/types";

/** How far on screen, in CSS pixels. */
export interface Distance {
  dx: number;
  dy: number;
}

/** How long after the drop a desk saying where the group landed may take before it counts as put back. */
export const SETTLE_MS = 250;

/** The canvas's zoom of the desktop in front (ADR 0550). */
export const zoomOf = (s: DeskState): number => s.zoom[desktopId(s)] ?? 1;

/** Window `id` of the desktop in front, as placed. */
export const placementOf = (s: DeskState, id: string): SurfacePlacement | undefined =>
  (s.wm.windows[s.wm.here] ?? []).find((p) => p.id === id);

/**
 * How much bigger or smaller the desk draws window `id` than its place says: the canvas's zoom,
 * about the screen's top left, but a floating window at its own size (ADR 0550).
 */
export const scaleOf = (s: DeskState, id: string): number =>
  placementOf(s, id)?.floating ? 1 : zoomOf(s);

/** Whether a window goes with its group: one pinned or filling a part stays (as desk-wm reads it). */
export const movable = (p: SurfacePlacement): boolean => !p.pinned && !p.fill && !p.restore;

/** The selected windows that are on the desktop in front, in the selection's order. */
export function selectedHere(s: DeskState): string[] {
  const here = new Set(s.wm.front.map((w) => w.id));
  return s.sweep.selected.filter((id) => here.has(id));
}

/** What a press on window `window`'s title bar grabs: its group while it is picked with others. */
export function titleGrab(s: DeskState, window: string): Grab {
  const p = placementOf(s, window);
  const others = selectedHere(s).filter((id) => id !== window);
  const picked = s.sweep.selected.includes(window) && others.length + s.sweep.floats.length > 0;
  return picked && p && movable(p)
    ? { kind: "group", window, with: others }
    : { kind: "move", window };
}

/**
 * What a press on a selected profile grabs: the group of the first selected window that can move,
 * with the rest; none while no selected window can, and the page moves the profiles itself.
 */
export function floatGrab(s: DeskState): Grab | undefined {
  const ids = selectedHere(s);
  const lead = ids.find((id) => {
    const p = placementOf(s, id);
    return p !== undefined && movable(p);
  });
  return lead ? { kind: "group", window: lead, with: ids.filter((id) => id !== lead) } : undefined;
}

/** `box` moved by `d`. */
export function away<T extends { x: number; y: number }>(box: T, d: Distance | undefined): T {
  return d ? { ...box, x: box.x + d.dx, y: box.y + d.dy } : box;
}

export interface GroupHeard {
  /** The selection is `d` from where it started on screen; none once it rests. */
  moved(d: Distance | undefined): void;
  /** It was dropped `d` from where it started, or put back (`null`); then `moved` hears none. */
  landed?(d: Distance | null): void;
}

/** Hear the selection move with the window the window manager holds for its group. */
export function watchGroupMove(ctx: Pick<ShellCtx, "store" | "held">, hear: GroupHeard) {
  let drag: { lead: string; start: Rect; zoom: number } | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;
  const from = (r: Rect, d: { start: Rect; zoom: number }): Distance => ({
    dx: (r.x - d.start.x) * d.zoom,
    dy: (r.y - d.start.y) * d.zoom,
  });
  const end = (d: Distance | null) => {
    clearTimeout(settle);
    settle = undefined;
    drag = undefined;
    hear.landed?.(d);
    hear.moved(undefined);
  };
  const begin = (s: DeskState, lead: string) => {
    const start = s.wm.front.find((w) => w.id === lead)?.rect;
    if (!start || s.sweep.selected.length + s.sweep.floats.length < 2) return undefined;
    // A window drawn as laid out moves by the screen's pixels; a normal one by the canvas's zoom.
    const zoom = placementOf(s, lead)?.floating ? 1 : zoomOf(s);
    return { lead, start, zoom };
  };
  const offs = [
    ctx.held.onChange(() => {
      const s = ctx.store.get();
      const lead = drag?.lead ?? selectedHere(s).find((id) => ctx.held.rect(id));
      const rect = lead ? ctx.held.rect(lead) : undefined;
      if (lead && rect) {
        drag ??= begin(s, lead);
        if (!drag) return;
        clearTimeout(settle);
        settle = undefined;
        hear.moved(from(rect, drag));
      } else if (drag && !settle) {
        settle = setTimeout(() => end(null), SETTLE_MS);
      }
    }),
    // The desk the drop publishes says where the grabbed window landed.
    ctx.store.watch(
      (s) => [s.wm.front],
      () => {
        if (!drag || !settle) return;
        const now = ctx.store.get().wm.front.find((w) => w.id === drag?.lead)?.rect;
        end(now ? from(now, drag) : null);
      },
    ),
  ];
  return () => {
    clearTimeout(settle);
    for (const off of offs) off();
  };
}
