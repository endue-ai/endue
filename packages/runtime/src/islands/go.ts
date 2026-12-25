/**
 * Going to an island and back (ADR 0800). An island lies on the canvas beside the person's view,
 * so going there is a pan: the canvas glides (`glide.ts`, ADR 0804) until the island fills the
 * free area of the app, at 100%, on the desktop it lies on, and the pan the person had is kept to
 * come back to. "My work" goes back there. A row of an island opens its window: the one it works
 * in comes into use, and an agent with none open gets its window, which the island takes in.
 * desk.islands.show and desk.islands.home run the same for keys, the talk line and Eris; the words
 * a person says for them are the desk's table's (`keywords/windows.json`).
 */
import { CommandError } from "../commands";
import { windowInUse } from "../eris/visiting";
import { edit } from "../shell/actions";
import { agentOfView, openAgent, windowShowing } from "../shell/agent-ref";
import type { ShellCtx } from "../shell/context";
import { panOf } from "../shell/Pan";
import type { DeskState } from "../shell/state";
import { zoomOf } from "../sweep/group";
import type { Edit } from "../wm/types";
import { islandsText } from "./copy";
import { type GlideCtx, glide } from "./glide";
import { type Island, type IslandRow, islandsOf } from "./model";
import { placed, screenOf, take } from "./mount";
import { windowName } from "./names";
import { inSight, panFor } from "./place";
import type { IslandsState } from "./types";

export const SHOW = "desk.islands.show";
export const HOME = "desk.islands.home";

/** How long a row waits for its agent's window to open. */
const OPEN_MS = 4000;

type Ctx = GlideCtx;

/**
 * Bring line `line`'s island into sight; false while it has no place on the canvas. Once there,
 * the desk keeps where the person came from; a hand that takes the canvas on the way keeps it.
 */
export async function goTo(ctx: Ctx, line: number): Promise<boolean> {
  const s = ctx.store.get();
  const place = s.islands.places[line];
  if (!place) return false;
  const home = s.islands.away?.home ?? panOf(s);
  const edits: Edit[] = [];
  if (place.desktop !== s.wm.here) edits.push({ op: "switch-to", desktop: place.desktop });
  if (zoomOf(s) !== 1) edits.push({ op: "zoom", to: 1 });
  if (edits.length) await edit(ctx, ...edits);
  if (await glide(ctx, panFor(place)))
    ctx.store.set((now) => ({ islands: { ...now.islands, away: { line, home } } }));
  return true;
}

/**
 * `s`'s islands once the person left the one they went to by hand (a pan, a zoom, another
 * desktop): they are at no island any more. Undefined while they are at it, or at none.
 */
export function leftIsland(s: DeskState): IslandsState | undefined {
  const away = s.islands.away;
  const place = away && s.islands.places[away.line];
  if (!away || !place) return undefined;
  const at = place.desktop === s.wm.here && inSight(place, panOf(s), zoomOf(s), screenOf(s));
  return at ? undefined : { ...s.islands, away: null };
}

/** Go to `island`; one with no window of its own opens its task in the task panel instead. */
export function showIsland(ctx: ShellCtx, island: Pick<Island, "line" | "task">): void {
  void goTo(ctx, island.line).then((went) => {
    if (went) return;
    const n = (ctx.store.get().erisThreadPicked?.n ?? 0) + 1;
    ctx.store.set({ taskPanel: true, erisThreadPicked: { task: island.task, n } });
  });
}

/** Back to where the person was before going to an island; false when they are there. */
export async function goHome(ctx: Ctx): Promise<boolean> {
  const s = ctx.store.get();
  const away = s.islands.away;
  if (!away) return false;
  ctx.store.set({ islands: { ...s.islands, away: null } });
  if (zoomOf(s) !== 1) await edit(ctx, { op: "zoom", to: 1 });
  await glide(ctx, away.home);
  return true;
}

/** The island's windows are ordinary again and its card goes: the person put it away. */
export function putAway(ctx: Pick<ShellCtx, "store">, line: number): void {
  ctx.store.set((s) => ({
    islands: { ...s.islands, gone: [...new Set([...s.islands.gone, line])] },
  }));
}

/**
 * Open what `row` of `island` works in: its window in the island comes into use; an agent with no
 * window open gets one, which the island takes in.
 */
export async function openRow(ctx: ShellCtx, island: Island, row: IslandRow): Promise<void> {
  let window = row.windows[0];
  if (!window && row.view) {
    const ref = agentOfView(row.view);
    const view = row.view;
    const open = () => windowShowing(ctx.store.get(), view);
    const had = open();
    if (!had && ref) openAgent(ctx, ref);
    window = had ?? (await appeared(ctx, open));
    if (!window) return;
    // One the person already had open stays theirs: it only comes into use.
    if (had) {
      await edit(ctx, { op: "reveal", id: had }, { op: "focus", window: had });
      return;
    }
    const s = ctx.store.get();
    ctx.store.set({ islands: placed(s, s.islands, island.line) });
    take(ctx.store, window, island.line);
  }
  if (!window) return;
  await goTo(ctx, island.line);
  if (windowInUse(ctx.store.get()) !== window) await edit(ctx, { op: "focus", window });
}

/** What `read` answers once it answers anything, or nothing after `OPEN_MS`. */
function appeared(ctx: ShellCtx, read: () => string | undefined): Promise<string | undefined> {
  return new Promise((resolve) => {
    const done = (value: string | undefined) => {
      off();
      cancel();
      resolve(value);
    };
    const off = ctx.store.watch(read, (value) => {
      if (value) done(value);
    });
    const cancel = ctx.ticker.after(OPEN_MS, () => done(undefined));
  });
}

const SHOW_ARGS = {
  type: "object",
  properties: {
    island: {
      type: "integer",
      minimum: 1,
      description:
        "The number of the request whose island to show, as the task list numbers it. Without one: the island that waits for the person, else the one at work.",
    },
  },
  additionalProperties: false,
};
const NO_ARGS = { type: "object", properties: {}, additionalProperties: false };

/** The islands' commands; returns their end. */
export function defineIslandCommands(ctx: ShellCtx): () => void {
  const { commands } = ctx.runtime;
  const say = (key: Parameters<typeof islandsText>[1]) => islandsText(ctx.store.get().lang, key);
  const offs = [
    commands.define(SHOW, {
      title: () => say("show"),
      owner: "desk",
      run: async (args) => {
        const n = (args as { island?: unknown } | undefined)?.island;
        const all = islandsOf(ctx.store.get(), ctx.tr, ctx.ticker.now(), (id) =>
          windowName(ctx, id),
        );
        const island = typeof n === "number" ? all.find((i) => i.n === n) : all[0];
        if (!island) throw new CommandError("failed", say("none"));
        if (!(await goTo(ctx, island.line))) throw new CommandError("failed", say("noPlace"));
        return { island: island.n, windows: island.windows };
      },
      agent: {
        description:
          "Bring a work island into sight: the windows a request of the person's opened while Eris and the agents worked on it, gathered beside the person's own windows. The canvas pans there; desk.islands.home goes back. Use it when the person asks to see what the agents are doing or where a request's windows are.",
        args: SHOW_ARGS,
      },
    }),
    commands.define(HOME, {
      title: () => say("home"),
      owner: "desk",
      run: async () => {
        if (!(await goHome(ctx))) throw new CommandError("failed", say("notAway"));
        return { home: true };
      },
      agent: {
        description:
          "Pan the canvas back to where the person was working before a work island was brought into sight.",
        args: NO_ARGS,
      },
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
