/**
 * She closes the windows her work is done with (ADR 0802). `spare.ts` says which windows of an
 * island are used up; this file follows her tasks and the desk's windows, asks the desk's buffers
 * which windows hold unsaved changes, and acts as the person set it
 * (`desk.islands.closing`): `tell` and `quiet` close a used-up window at once, `ask` lists it in
 * the store (`islands.spare`) for the island's card and her question (`ask.ts`). A window closes
 * as the person's own close does (`shell/windows.ts`), so the log of closed windows keeps what
 * brings it back; what she closed is kept in `islands.closed`, the last first, for the card.
 * `closeSpare` closes them on the person's word or hers, `reopen` brings them back into their
 * island, the person's from then on.
 */
import { closedOf } from "../eris-context/closed";
import { reopenWindow } from "../eris-context/reopen";
import { appOf } from "../instances";
import type { ShellCtx } from "../shell/context";
import type { DeskState } from "../shell/state";
import { closeWindow } from "../shell/windows";
import { windowApps } from "../surface/placed";
import { goTo } from "./go";
import { placed } from "./mount";
import { windowName } from "./names";
import { closingOf, islandsOn, touchesClosing } from "./settings";
import { type Facts, hersOf, usedUpAt } from "./spare";
import type { Closed } from "./types";

/** Whether window `id` shows a buffer with unsaved changes, or a terminal with a program running. */
export function unsavedIn(ctx: Pick<ShellCtx, "store" | "runtime">, id: string): boolean {
  const buffers = ctx.runtime.buffers;
  if (!buffers) return false;
  return windowApps(ctx.store.get(), id).some((app) =>
    buffers.ofWindow(app).some((b) => b.modified),
  );
}

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/** Close windows `ids` of the islands, one after another; what closed, the last first. */
async function shut(ctx: ShellCtx, ids: readonly string[], quiet: boolean): Promise<Closed[]> {
  const out: Closed[] = [];
  for (const id of ids) {
    const s = ctx.store.get();
    const owned = s.islands.owned[id];
    if (!owned || !s.wm.ids.includes(id) || unsavedIn(ctx, id)) continue;
    const app = windowApps(s, id)[0];
    const entry: Closed = {
      id,
      line: owned.line,
      title: windowName(ctx, id),
      at: ctx.ticker.now(),
      ...(app ? { app: appOf(app) } : {}),
      ...(quiet ? { quiet: true } : {}),
    };
    await closeWindow(ctx, id).catch(() => undefined);
    if (ctx.store.get().wm.ids.includes(id)) continue;
    out.unshift(entry);
    ctx.store.set((now) => ({
      islands: {
        ...now.islands,
        spare: now.islands.spare.filter((w) => w !== id),
        closed: [entry, ...now.islands.closed.filter((c) => c.id !== id)],
      },
    }));
  }
  return out;
}

/** Follow her tasks and close what her work is done with; returns its end. */
export function mountClosing(ctx: ShellCtx): () => void {
  const { store } = ctx;
  const settings = ctx.runtime.settings;
  const facts: Facts = { unsaved: (id) => unsavedIn(ctx, id) };
  let due: (() => void) | undefined;
  let closing = Promise.resolve();

  /** The windows used up at `now`, and when the next one is. */
  const usedUp = (s: DeskState, now: number): { spare: string[]; next?: number } => {
    const spare: string[] = [];
    let next: number | undefined;
    for (const [id, owned] of Object.entries(s.islands.owned)) {
      const at = usedUpAt(s, id, owned, facts);
      if (at === undefined) continue;
      if (at <= now) spare.push(id);
      else next = Math.min(next ?? at, at);
    }
    return { spare, ...(next === undefined ? {} : { next }) };
  };

  const look = (): void => {
    const s = store.get();
    const now = ctx.ticker.now();
    const on = islandsOn(settings);
    const { spare, next } = on ? usedUp(s, now) : { spare: [] };
    due?.();
    due = next === undefined ? undefined : ctx.ticker.after(next - now + 1, look);
    const mode = closingOf(settings);
    const waits = mode === "ask" ? spare : [];
    if (!same(waits, s.islands.spare)) store.set({ islands: { ...s.islands, spare: waits } });
    if (mode === "ask" || !spare.length) return;
    closing = closing
      .then(async () => {
        // As things stand once its turn comes: the person may have taken one meanwhile.
        const still = usedUp(store.get(), ctx.ticker.now()).spare;
        await shut(ctx, still, mode === "quiet");
      })
      .catch(() => undefined);
  };

  const offs = [
    store.watch(
      (s) => [s.erisTasks, s.islands.owned, s.islands.away, s.wm.windows, s.focused],
      look,
    ),
    settings.onChange((keys) => {
      if (touchesClosing(keys)) look();
    }),
    ctx.runtime.buffers?.onChange(look),
  ];
  look();
  return () => {
    due?.();
    for (const off of offs) off?.();
  };
}

/**
 * Close the windows of line `line`'s island her work is done with, now, on the person's word or
 * hers: those that wait for it, or with `all` every window the line opened that the person did
 * not make theirs and that holds nothing unsaved. Without a line: of every island.
 */
export function closeSpare(ctx: ShellCtx, line?: number, all = false): Promise<Closed[]> {
  const s = ctx.store.get();
  const mine = (id: string) => line === undefined || s.islands.owned[id]?.line === line;
  const lines =
    line === undefined ? [...new Set(Object.values(s.islands.owned).map((o) => o.line))] : [line];
  const ids = all
    ? lines.flatMap((l) => hersOf(s, l, { unsaved: (id) => unsavedIn(ctx, id) }))
    : s.islands.spare.filter(mine);
  return shut(ctx, ids, false);
}

/**
 * Bring back what she closed: the windows `windows` names, else every one of line `line`, else
 * every one. Each comes back where it was, in its island, which lays it out with the others; it
 * is the person's from then on, and the island comes into sight. The windows that came back.
 */
export async function reopen(
  ctx: ShellCtx,
  line?: number,
  windows?: readonly string[],
): Promise<string[]> {
  const log = closedOf(ctx.store);
  const wanted = ctx.store
    .get()
    .islands.closed.filter(
      (c) => (line === undefined || c.line === line) && (!windows || windows.includes(c.id)),
    )
    .reverse();
  const back: string[] = [];
  let at: number | undefined;
  for (const entry of wanted) {
    const id = log
      ? await reopenWindow(ctx, log, entry.id).then(
          (r) => r.id,
          () => undefined,
        )
      : undefined;
    ctx.store.set((s) => {
      const closed = s.islands.closed.filter((c) => c !== entry && c.id !== entry.id);
      if (!id) return { islands: { ...s.islands, closed } };
      const islands = placed(s, { ...s.islands, closed }, entry.line);
      return {
        islands: {
          ...islands,
          owned: { ...islands.owned, [id]: { line: entry.line, kept: true } },
        },
      };
    });
    if (!id) continue;
    back.push(id);
    at ??= entry.line;
  }
  if (at !== undefined) await goTo(ctx, at);
  return back;
}
