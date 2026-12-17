/**
 * "As before" (ADR 0803): the desk keeps what each tidying replaced (`types.ts`) and puts the
 * latest back, the windows it moved where they were and the ones it put in the drawer out again.
 * desk.windows.restore-arrangement asks here first (`arrange/commands.ts`): the latest of the
 * desktop in front is the desk's own, or the window manager's tile or cascade, which it then
 * restores itself. An entry the undo stack names (ADR 0077) is put back from what it holds, kept
 * here or not. The window in use keeps the keys.
 */
import { windowInUse } from "../eris/visiting";
import { edit, windowsOf } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { handOvers } from "../shell/hand-over";
import type { DeskState, Store } from "../shell/state";
import type { Edit } from "../wm/types";
import { type Arrangement, isTidied, type Tidied } from "./types";

/** How many entries a desktop keeps. */
export const KEPT = 20;

type Ctx = Pick<ShellCtx, "store" | "wm">;

let made = 0;
/** A name for the next entry, its own in this run of the desk. */
export const nextEntry = (): string => `tidy-${++made}`;

/** Keep `entry` as the latest of its desktop. */
export function keep(store: Pick<Store, "set">, entry: Tidied | Arrangement): void {
  store.set((s) => {
    let own = 0;
    const log = [entry, ...s.tidy.log.filter((e) => e.entry !== entry.entry)].filter(
      (e) => e.desktop !== entry.desktop || ++own <= KEPT,
    );
    return { tidy: { ...s.tidy, log } };
  });
}

const drop = (store: Pick<Store, "set">, entry: string): void =>
  store.set((s) => ({ tidy: { ...s.tidy, log: s.tidy.log.filter((e) => e.entry !== entry) } }));

/** Whether the desktop in front has something to put back, the desk's or the window manager's. */
export const restorable = (s: DeskState): boolean =>
  s.wm.restorable || s.tidy.log.some((e) => e.desktop === s.wm.here && isTidied(e));

/**
 * Put back the latest tidying of the desktop in front, or the one `named`. Answers what it put
 * back; undefined when that one is the window manager's to restore, or there is none.
 */
export async function putBack(
  ctx: Ctx,
  named?: unknown,
): Promise<{ entry: string; windows: number } | undefined> {
  const s = ctx.store.get();
  let entry: Tidied;
  if (named !== undefined) {
    const id = (named as { entry?: unknown } | null)?.entry;
    if (typeof id === "string") drop(ctx.store, id);
    if (!isTidied(named)) return undefined;
    entry = named;
  } else {
    const top = s.tidy.log.find((e) => e.desktop === s.wm.here);
    if (!top) return undefined;
    drop(ctx.store, top.entry);
    if (!isTidied(top)) return undefined;
    entry = top;
  }
  const inUse = windowInUse(s);
  const edits: Edit[] = [];
  for (const id of entry.away) {
    const item = s.drawer.find((i) => i.kind === "surface" && i.placement?.id === id);
    if (!item) continue;
    handOvers(ctx.store).tell({ act: "back", item: item.id });
    edits.push({ op: "bring-back", item: item.id });
  }
  const here = new Set([...windowsOf(s).map((w) => w.id), ...entry.away]);
  for (const b of entry.windows)
    if (here.has(b.id))
      edits.push({ op: "set-geometry", geometry: { id: b.id, x: b.x, y: b.y, w: b.w, h: b.h } });
  const windows = edits.length;
  if (inUse && windows > 0) edits.push({ op: "focus", window: inUse });
  if (windows > 0) await edit(ctx, ...edits);
  return { entry: entry.entry, windows };
}
