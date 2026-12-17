/**
 * Keeps her work's islands as her tasks and the desk's windows change (ADR 0800). A window that
 * appears because one of her tools needed its app (`own.ts`) is taken into its line's island: the
 * island gets its region beside the person's view the first time (`place.ts`), its windows are
 * laid out there without overlap, the one that waits for the person largest, and the window the
 * person was using, their own or one of an island they are at, keeps the keys. A window the
 * person then moves or resizes is theirs to place: the island lays it out no more. One they put
 * the keys in is theirs to keep: she does not close it (ADR 0802). A window that closed, and a
 * line the task list let go, leave the account; once no island has a place, the row starts beside
 * wherever the person is next time. Off (`settings.ts`), no window is taken; islands that stand
 * keep theirs. The store's `islands` is the one account (`types.ts`); `take` adds a window to it
 * by hand.
 */
import { lineOf } from "../eris/task-lines";
import { windowInUse } from "../eris/visiting";
import { edit, windowsOf } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { panOf } from "../shell/Pan";
import type { DeskState, Store } from "../shell/state";
import type { Edit, Rect } from "../wm/types";
import { waitingWindows } from "./model";
import { AtWork } from "./own";
import { freeArea, freeSlot, layout, regionOf, type Screen, sameRect, windowArea } from "./place";
import { islandsOn, touchesIslands } from "./settings";
import type { IslandsState, Owned, Placed } from "./types";

type Ctx = Pick<ShellCtx, "store" | "wm" | "ticker"> & Partial<Pick<ShellCtx, "runtime">>;

/** The app's size as the window manager has it; the reference frame before it says. */
export const screenOf = (s: DeskState): Screen =>
  s.wm.screen.w > 0 && s.wm.screen.h > 0 ? s.wm.screen : { w: 1440, h: 900 };

const rectOf = (p: Rect): Rect => ({ x: p.x, y: p.y, w: p.w, h: p.h });

/** Window `id` is line `line`'s from now on: the island lays it out with its others. */
export function take(store: Pick<Store, "get" | "set">, id: string, line: number): void {
  store.set((s) => ({
    islands: { ...s.islands, owned: { ...s.islands.owned, [id]: { line } } },
  }));
}

/** `islands` with a region for line `line` on the desktop in front, if it has none yet. */
export function placed(s: DeskState, islands: IslandsState, line: number): IslandsState {
  if (islands.places[line]) return islands;
  const screen = screenOf(s);
  const base = islands.base ?? freeArea(screen, islands.away?.home ?? panOf(s));
  const slot = freeSlot(Object.values(islands.places));
  const place: Placed = { ...regionOf(slot, base, screen), desktop: s.wm.here };
  return { ...islands, base, places: { ...islands.places, [line]: place } };
}

/** `islands` without the windows that closed and the lines the task list let go. */
function pruned(s: DeskState, islands: IslandsState): IslandsState {
  const open = new Set(s.wm.ids);
  const lines = new Set(s.erisTasks.map(lineOf));
  const alive = (line: number) => lines.has(line) && !islands.gone.includes(line);
  const owned = Object.fromEntries(
    Object.entries(islands.owned).filter(([id, o]) => open.has(id) && alive(o.line)),
  );
  const places = Object.fromEntries(
    Object.entries(islands.places).filter(([line]) => alive(Number(line))),
  );
  const gone = islands.gone.filter((line) => lines.has(line));
  // What she closed is kept while its line is listed and the window has not come back.
  const closed = islands.closed.filter((c) => alive(c.line) && !open.has(c.id));
  const spare = islands.spare.filter((id) => id in owned);
  const same =
    Object.keys(owned).length === Object.keys(islands.owned).length &&
    Object.keys(places).length === Object.keys(islands.places).length &&
    gone.length === islands.gone.length &&
    closed.length === islands.closed.length &&
    spare.length === islands.spare.length;
  if (same) return islands;
  const none = Object.keys(places).length === 0;
  return { ...islands, owned, places, gone, closed, spare, base: none ? null : islands.base };
}

/** The windows of line `line` the island lays out, the one that waits for the person first. */
function laidOut(s: DeskState, islands: IslandsState, line: number): string[] {
  const here = new Set(windowsOf(s).map((w) => w.id));
  const ids = Object.entries(islands.owned)
    .filter(([id, o]) => o.line === line && !o.moved && here.has(id))
    .map(([id]) => id);
  const waiting = new Set(waitingWindows(s, line, ids));
  return [...ids.filter((id) => waiting.has(id)), ...ids.filter((id) => !waiting.has(id))];
}

/** The person places windows `ids` themselves from now on: no island lays them out (ADR 0803). */
export function leave(store: Pick<Store, "get" | "set">, ids: readonly string[]): void {
  const owned = { ...store.get().islands.owned };
  let changed = false;
  for (const id of ids) {
    const o = owned[id];
    if (!o || o.moved) continue;
    owned[id] = { ...o, moved: true };
    changed = true;
  }
  if (changed) store.set((s) => ({ islands: { ...s.islands, owned } }));
}

/**
 * Line `line`'s island lays all its windows out again, those the person moved too (ADR 0803):
 * where each goes. The account forgets where they were, so wherever they are next the island put
 * them, and it lays them out itself once they changed.
 */
export function relaid(store: Pick<Store, "get" | "set">, line: number): (Rect & { id: string })[] {
  const s = store.get();
  const place = s.islands.places[line];
  if (!place || place.desktop !== s.wm.here) return [];
  const owned: Record<string, Owned> = { ...s.islands.owned };
  for (const [id, o] of Object.entries(owned))
    if (o.line === line) owned[id] = { line, ...(o.kept ? { kept: o.kept } : {}) };
  const ids = laidOut(s, { ...s.islands, owned }, line);
  const rects = layout(ids.length, windowArea(place));
  store.set({ islands: { ...s.islands, owned } });
  return ids.flatMap((id, i) => {
    const to = rects[i];
    return to ? [{ id, ...to }] : [];
  });
}

/** Keep the islands; returns their end. */
export function mountIslands(ctx: Ctx): () => void {
  const { store } = ctx;
  const settings = ctx.runtime?.settings;
  const atWork = new AtWork();
  /** The windows the desk had already: only one that appears later can be her work's. */
  const known = new Set(store.get().wm.ids);
  /** The window that had the keys last, before a window her work opened took them. */
  let mine: string | undefined;
  /** The windows just taken, which have the keys only until they are given back. */
  const fresh = new Set<string>();
  /** The windows an island is moving now: where they land is not the person's doing. */
  const placing = new Set<string>();
  /** The window in use when the desk was read last, and the one an island gives the keys back to. */
  let last = windowInUse(store.get());
  let giving: string | undefined;

  /** Lay every island's windows out where they belong; the keys go back to the person's window. */
  const arrange = async (refocus: boolean): Promise<void> => {
    const s = store.get();
    const edits: Edit[] = [];
    const moving: string[] = [];
    for (const [key, place] of Object.entries(s.islands.places)) {
      if (place.desktop !== s.wm.here) continue;
      const ids = laidOut(s, s.islands, Number(key));
      const rects = layout(ids.length, windowArea(place));
      ids.forEach((id, i) => {
        const to = rects[i];
        const at = s.islands.owned[id]?.at;
        if (!to || (at && sameRect(at, to))) return;
        edits.push({ op: "set-geometry", geometry: { id, ...to } });
        moving.push(id);
      });
    }
    const back = refocus && mine && s.wm.ids.includes(mine) ? mine : undefined;
    if (back && windowInUse(s) !== back) edits.push({ op: "focus", window: back });
    const taken = [...fresh];
    if (!edits.length) {
      for (const id of taken) fresh.delete(id);
      return;
    }
    for (const id of moving) placing.add(id);
    giving = back;
    try {
      await edit(ctx, ...edits);
    } finally {
      giving = undefined;
      for (const id of taken) fresh.delete(id);
      // Where the window manager put each (its smallest size, an app's fixed one) is its place.
      const now = store.get();
      const at = new Map(windowsOf(now).map((w) => [w.id, rectOf(w)]));
      const owned: Record<string, Owned> = { ...now.islands.owned };
      for (const id of moving) {
        placing.delete(id);
        const o = owned[id];
        const rect = at.get(id);
        if (o && rect) owned[id] = { ...o, at: rect };
      }
      store.set({ islands: { ...now.islands, owned } });
    }
  };

  /** What changed is read at once, so a call of hers that came and went between is not missed. */
  const read = (): boolean => {
    const s = store.get();
    const now = ctx.ticker.now();
    atWork.update(s.erisTasks, now);
    const inUse = windowInUse(s);
    let islands = pruned(s, s.islands);
    // New windows: her work's when her tool at their app opened them.
    let took = false;
    const all = new Set(s.wm.ids);
    for (const id of all) {
      if (known.has(id)) continue;
      known.add(id);
      const line = islandsOn(settings) ? atWork.claim(s, id, now) : undefined;
      if (line === undefined || islands.gone.includes(line) || islands.owned[id]) continue;
      islands = { ...islands, owned: { ...islands.owned, [id]: { line } } };
      fresh.add(id);
      took = true;
    }
    for (const id of known) if (!all.has(id)) known.delete(id);
    // The window in use, the person's own or one of an island they are at, gets the keys back.
    if (inUse && !fresh.has(inUse)) mine = inUse;
    // A window of an island the person put the keys in is theirs: she closes it no more (ADR 0802).
    if (inUse !== last) {
      last = inUse;
      const o = inUse ? islands.owned[inUse] : undefined;
      if (inUse && o && !o.kept && !fresh.has(inUse) && inUse !== giving)
        islands = { ...islands, owned: { ...islands.owned, [inUse]: { ...o, kept: true } } };
    }
    // A window the person moved or resized is theirs to place.
    const at = new Map(windowsOf(s).map((w) => [w.id, rectOf(w)]));
    for (const [id, o] of Object.entries(islands.owned)) {
      const rect = at.get(id);
      if (!o.at || o.moved || placing.has(id) || !rect || sameRect(rect, o.at)) continue;
      islands = { ...islands, owned: { ...islands.owned, [id]: { ...o, moved: true } } };
    }
    for (const o of Object.values(islands.owned)) islands = placed(s, islands, o.line);
    if (islands !== s.islands) store.set({ islands });
    return took;
  };

  /** The windows are laid out one batch after another, in the order the changes came. */
  let laying = Promise.resolve();
  let refocus = false;
  const update = (): void => {
    if (read()) refocus = true;
    laying = laying
      .then(() => {
        const back = refocus;
        refocus = false;
        return arrange(back);
      })
      .catch(() => undefined);
  };

  const offs = [
    store.watch(
      (s) => [s.wm.ids, s.wm.windows, s.erisTasks, s.focused, Object.keys(s.islands.owned)],
      update,
    ),
    store.watch((s) => s.islands.gone, update),
    settings?.onChange?.((keys) => {
      if (touchesIslands(keys)) update();
    }),
  ];
  update();
  return () => {
    for (const off of offs) off?.();
  };
}
