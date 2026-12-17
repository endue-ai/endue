/**
 * The desk makes room by itself (ADR 0803). A window that just opened over the window in use is
 * put in the free room beside it (`room.ts`), as desk.windows.make-room does, when there is such
 * room; it stays where it is when there is none. Only that window moves: nothing the person
 * placed does. Left alone are a window of Eris's work (it goes to its island, ADR 0800), one that
 * came back to its own place, a tab the person pulled out into a window of its own, windows that
 * open several at once, the desk coming back (a start, a profile that comes in, its places put
 * back), and every window while the person is at an island.
 * The person's setting says how (`settings.ts`): a line that asks, the move with a line that
 * offers Undo, the move alone, or nothing. The line is a passing notice (`notify.ts`).
 */
import { RESTORE } from "../arrange/commands";
import { arrangeText } from "../arrange/copy";
import { windowInUse } from "../eris/visiting";
import { windowName } from "../islands/names";
import { sameRect } from "../islands/place";
import type { SurfacePlacement } from "../modes/types";
import { windowsOf } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { panOf } from "../shell/Pan";
import type { DeskState } from "../shell/state";
import { LAUNCHER, tabsOf } from "../surface/tree";
import type { Rect } from "../wm/types";
import { MAKE_ROOM } from "./commands";
import { inSight, sight } from "./layout";
import { covers, roomFor } from "./room";
import { makingRoomOf } from "./settings";
import { isTidied } from "./types";
import { areaOf, plain, rectOf } from "./windows";

/** How long the line shows. */
export const NOTE_MS = 6000;
/** How long after a profile comes in the windows that open are its own. */
export const SETTLE_MS = 3000;

const placements = (s: DeskState) => Object.values(s.wm.windows).flat();

/** What a window's tabs show; a launcher is nobody's (`surface/tree.ts`). */
const viewsOf = (p: SurfacePlacement): string[] =>
  tabsOf(p)
    .map((t) => t.view)
    .filter((view) => view !== LAUNCHER);

/** Make room for new windows; returns its end. */
export function mountMakingRoom(ctx: ShellCtx): () => void {
  const { store } = ctx;
  const settings = ctx.runtime.settings;
  const say = (key: Parameters<typeof arrangeText>[1], vars?: Record<string, string>) =>
    arrangeText(store.get().lang, key, vars);
  /** The windows the desk had, where each was, and every view they showed. */
  const known = new Set(store.get().wm.ids);
  let rects = new Map<string, Rect>();
  let views = new Set<string>();
  /** Where a window that left was: one that comes back there is not new. */
  const left = new Map<string, Rect>();
  let inUse = windowInUse(store.get());
  /** The new window to look at once it has a place, and the window that was in use before it. */
  let coming: { id: string; under: string } | undefined;
  /** The desk coming back: until its start is over, and a while after a profile comes in. */
  let begun = !ctx.started;
  let mode = store.get().modeId;
  let settles = 0;
  let dirty = store.get().wm.dirty;

  const consider = async (id: string, underId: string): Promise<void> => {
    const s = store.get();
    const mode = makingRoomOf(settings);
    if (mode === "off" || s.islands.away || s.islands.owned[id]) return;
    const all = windowsOf(s);
    const p = all.find((w) => w.id === id);
    const under = all.find((w) => w.id === underId);
    if (!p || !under || p === under || !plain(p) || !plain(under)) return;
    if (!covers(p, under)) return;
    const screen = s.wm.screen.w > 0 ? s.wm.screen : { w: 1440, h: 900 };
    if (!inSight(under, sight(screen, panOf(s), s.zoom[s.wm.here] ?? 1))) return;
    const others = all.filter((w) => w !== p && w !== under && plain(w)).map(rectOf);
    if (!roomFor(rectOf(p), rectOf(under), others, areaOf(s))) return;
    const names = { window: windowName(ctx, id), under: windowName(ctx, underId) };
    const args = { window: id, for: underId };
    if (mode === "ask") {
      ctx.runtime.notify({
        caller: "desk",
        title: say("overlap", names),
        actions: [{ label: say("putBeside"), command: MAKE_ROOM, args }],
        passes: NOTE_MS,
      });
      return;
    }
    const done = await ctx.runtime.commands.run(MAKE_ROOM, args).catch(() => undefined);
    if (mode !== "tell" || !isTidied(done) || !done.windows.length) return;
    ctx.runtime.notify({
      caller: "desk",
      title: say("madeRoom", names),
      actions: [{ label: say("undo"), command: RESTORE, args: { result: done } }],
      passes: NOTE_MS,
    });
  };

  const read = (): void => {
    const s = store.get();
    if (s.modeId !== mode && begun) settles = ctx.wall() + SETTLE_MS;
    mode = s.modeId;
    // The session's moves dropped: the profile's places are back, and so are its windows.
    const back = !begun || ctx.wall() < settles || (dirty && !s.wm.dirty);
    dirty = s.wm.dirty;
    const ids = new Set(s.wm.ids);
    const all = placements(s);
    const fresh = [...ids].filter((id) => !known.has(id));
    for (const id of known) {
      if (ids.has(id)) continue;
      known.delete(id);
      const was = rects.get(id);
      if (was) left.set(id, was);
    }
    for (const id of fresh) known.add(id);
    if (fresh.length === 1 && inUse && inUse !== fresh[0] && !back)
      coming = { id: fresh[0] as string, under: inUse };
    else if (fresh.length > 0) coming = undefined;
    if (coming && !ids.has(coming.id)) {
      left.delete(coming.id);
      coming = undefined;
    }
    const placed = coming && all.find((w) => w.id === coming?.id);
    if (coming && placed) {
      const { id, under } = coming;
      coming = undefined;
      const was = left.get(id);
      left.delete(id);
      // A window back in its own place, or a tab the person pulled out: theirs, not new.
      const theirs = (was && sameRect(was, placed)) || viewsOf(placed).some((v) => views.has(v));
      // After every watcher of this change: the islands take her work's windows first.
      if (!theirs) queueMicrotask(() => void consider(id, under).catch(() => undefined));
    }
    rects = new Map(all.map((w) => [w.id, rectOf(w)]));
    views = new Set(all.flatMap(viewsOf));
    const now = windowInUse(s);
    if (now && !coming) inUse = now;
  };

  rects = new Map(placements(store.get()).map((w) => [w.id, rectOf(w)]));
  views = new Set(placements(store.get()).flatMap(viewsOf));
  void ctx.started?.then(() => {
    begun = true;
  });
  return store.watch((s) => [s.wm.ids, s.wm.windows, s.focused, s.modeId], read);
}
