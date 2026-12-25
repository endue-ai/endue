/**
 * desk.windows.tidy, desk.windows.feature and desk.windows.make-room (ADR 0803): the desk tidies
 * the windows the person sees, on their word or Eris's. Tidy lays them out without overlap, the
 * window in use largest (`layout.ts`); at a work island the island lays its windows out again
 * (ADR 0800). Feature gives the windows named the view and puts the others in the drawer.
 * Make-room moves a window beside the one it covers (`room.ts`). Each keeps what it replaced
 * (`log.ts`) and names desk.windows.restore-arrangement as its undo (ADR 0077): "as before" puts
 * it back. A window of an island that feature or make-room touched is the person's to place.
 */
import { RESTORE } from "../arrange/commands";
import { type ArrangeCopyKey, arrangeText } from "../arrange/copy";
import { CommandError } from "../commands";
import { windowInUse } from "../eris/visiting";
import { leave, relaid } from "../islands/mount";
import { windowName } from "../islands/names";
import { windowArea } from "../islands/place";
import { edit, windowsOf } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { handOvers } from "../shell/hand-over";
import type { DeskState } from "../shell/state";
import type { Edit, Rect } from "../wm/types";
import { shared, tidied } from "./layout";
import { keep, nextEntry, putBack } from "./log";
import { covers, roomFor } from "./room";
import type { Before, Tidied, TidyKind } from "./types";
import { areaOf, inView, plain, rectOf } from "./windows";

export const TIDY = "desk.windows.tidy";
export const FEATURE = "desk.windows.feature";
export const MAKE_ROOM = "desk.windows.make-room";

const UNDO = "One undoable step: desk.windows.restore-arrangement puts every window back.";
const NO_ARGS = { type: "object", properties: {}, additionalProperties: false };
const FEATURE_ARGS = {
  type: "object",
  properties: {
    windows: {
      type: "array",
      items: { type: "string" },
      description:
        "The windows to show, by id (desk.windows.list), the one to make largest first. Without any: the window in use.",
    },
  },
  additionalProperties: false,
};
const ROOM_ARGS = {
  type: "object",
  properties: {
    window: {
      type: "string",
      description: "The window to move, by id. Without one: the window in use.",
    },
    for: {
      type: "string",
      description:
        "The window it should no longer cover, by id. Without one: the window it covers most.",
    },
  },
  additionalProperties: false,
};

const same = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** The island the person is at, when it lies on the desktop in front. */
function islandAt(s: DeskState) {
  const line = s.islands.away?.line;
  const place = line === undefined ? undefined : s.islands.places[line];
  return line !== undefined && place?.desktop === s.wm.here ? { line, place } : undefined;
}

/** The three commands; returns their end. */
export function defineTidyCommands(ctx: ShellCtx): () => void {
  const { commands } = ctx.runtime;
  const { store } = ctx;
  const say = (key: ArrangeCopyKey) => arrangeText(store.get().lang, key);
  const fail = (key: ArrangeCopyKey) => new CommandError("failed", say(key));
  const at = (s: DeskState, id: string) => windowsOf(s).find((p) => p.id === id);

  /** Move windows to `moves` and keep what that replaced; nothing moved keeps nothing. */
  const settle = async (
    kind: TidyKind,
    moves: (Rect & { id: string })[],
    away: string[] = [],
    focus?: string,
  ): Promise<Tidied> => {
    const s = store.get();
    const windows: Before[] = [];
    const edits: Edit[] = [];
    for (const id of away) {
      handOvers(store).tell({ act: "away", window: id });
      edits.push({ op: "put-away", id, name: windowName(ctx, id), now: Math.round(ctx.wall()) });
    }
    for (const { id, ...to } of moves) {
      const p = at(s, id);
      if (!p || same(p, to)) continue;
      windows.push({ id, ...rectOf(p) });
      edits.push({ op: "set-geometry", geometry: { id, ...to } });
    }
    if (focus && edits.length) edits.push({ op: "focus", window: focus });
    const entry: Tidied = { desktop: s.wm.here, entry: nextEntry(), kind, windows, away };
    if (!edits.length) return entry;
    await edit(ctx, ...edits);
    keep(store, entry);
    return entry;
  };

  const offs = [
    commands.define(TIDY, {
      title: () => say("tidy"),
      owner: "desk",
      undo: RESTORE,
      run: async (): Promise<Tidied> => {
        const s = store.get();
        const island = islandAt(s);
        if (island) {
          const moves = relaid(store, island.line);
          if (!moves.length) throw fail("nothingToTidy");
          return settle("tidy", moves);
        }
        const seen = inView(s);
        if (!seen.length) throw fail("nothingToTidy");
        const inUse = windowInUse(s);
        // The window in use first; with none in sight, the one in front.
        const lead = seen.find((p) => p.id === inUse) ?? (seen.at(-1) as (typeof seen)[number]);
        const order = [lead, ...seen.filter((p) => p !== lead)];
        const rects = tidied(order.length, areaOf(s));
        leave(
          store,
          order.map((p) => p.id),
        );
        return settle(
          "tidy",
          order.map((p, i) => ({ id: p.id, ...(rects[i] as Rect) })),
        );
      },
      agent: {
        description: `Tidy the windows the person sees: lay them out without overlap, the window in use largest and the others beside it. At a work island its windows take the island's own layout again. Floating, filled and pinned windows stay where they are. Use it when the person asks to tidy or clean up the windows, or when they left keeping the screen tidy to you and it has become a pile. ${UNDO}`,
        args: NO_ARGS,
      },
    }),
    commands.define(FEATURE, {
      title: () => say("feature"),
      owner: "desk",
      undo: RESTORE,
      run: async (args): Promise<Tidied> => {
        const s = store.get();
        const given = (args as { windows?: unknown } | undefined)?.windows;
        const inUse = windowInUse(s);
        const named = Array.isArray(given)
          ? given.filter((id): id is string => typeof id === "string")
          : [];
        const asked = named.length ? [...new Set(named)] : inUse ? [inUse] : [];
        if (!asked.length) throw fail("noWindow");
        if (asked.some((id) => !at(s, id))) throw fail("notHere");
        const shown = asked.filter((id) => plain(at(s, id) as NonNullable<ReturnType<typeof at>>));
        if (!shown.length) throw fail("nothingToTidy");
        const island = islandAt(s);
        const rects = tidied(shown.length, island ? windowArea(island.place) : areaOf(s));
        const away = inView(s)
          .map((p) => p.id)
          .filter((id) => !asked.includes(id));
        leave(store, [...shown, ...away]);
        const lead = shown[0] as string;
        return settle(
          "feature",
          shown.map((id, i) => ({ id, ...(rects[i] as Rect) })),
          away,
          inUse && shown.includes(inUse) ? inUse : lead,
        );
      },
      agent: {
        description: `Show only some windows, large: the windows named take the view, the first the largest, and the other windows the person sees go into the drawer, which brings each back. Use it for "only the plan and the budget, large" or "just this one": find the ids with desk.windows.list. Floating and pinned windows stay where they are. ${UNDO} Those in the drawer come back too.`,
        args: FEATURE_ARGS,
      },
    }),
    commands.define(MAKE_ROOM, {
      title: () => say("makeRoom"),
      owner: "desk",
      undo: RESTORE,
      run: async (args): Promise<Tidied> => {
        const s = store.get();
        const given = (args ?? {}) as { window?: unknown; for?: unknown };
        const id = typeof given.window === "string" ? given.window : windowInUse(s);
        if (!id) throw fail("noWindow");
        const p = at(s, id);
        if (!p) throw fail("notHere");
        if (!plain(p)) throw fail("noRoom");
        const others = windowsOf(s).filter((w) => w.id !== id && plain(w));
        const under =
          typeof given.for === "string"
            ? others.find((w) => w.id === given.for)
            : others.filter((w) => covers(p, w)).sort((a, b) => shared(p, b) - shared(p, a))[0];
        if (!under) throw fail(typeof given.for === "string" ? "notHere" : "coversNone");
        const to = roomFor(
          rectOf(p),
          rectOf(under),
          others.filter((w) => w !== under).map(rectOf),
          areaOf(s),
        );
        if (!to) throw fail("noRoom");
        leave(store, [id]);
        const done = await settle("room", [{ id, ...to }]);
        // A window that keeps its own size (an app's fixed page) may still lie over it: no room.
        const landed = at(store.get(), id);
        if (landed && shared(landed, under) > 0) {
          await putBack(ctx, done);
          throw fail("noRoom");
        }
        return done;
      },
      agent: {
        description: `Move a window out of the way of the one it covers: into the free room beside that window, made smaller when the room is. Fails when there is no free room beside it. Use it when a window that just opened hides what the person is working in. ${UNDO}`,
        args: ROOM_ARGS,
      },
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
