/**
 * Which windows of an island her work is done with (ADR 0802). A window is used up once every
 * task of the line that worked in it ended well, she only looked there (`looks.ts`: no call that
 * may have made or changed something, which would make the window a result) and `DONE_WITH_MS`
 * passed since. While she works she may come back to a window, and closing it would lose what its
 * app shows, so a window waits for its tasks to end; a task that goes on from them in the line
 * keeps their windows too, a part that runs beside them does not. A window is never used up while
 * it is the person's: one they put the keys in or brought back (`kept`), moved or resized, pinned,
 * floating or filling a part of the app, the window in use, a window of the island they are
 * looking at, or one with unsaved changes or a program still running. Pure: who mounts it
 * (`close.ts`) says which windows hold unsaved changes.
 */
import { lineOf } from "../eris/task-lines";
import { type ErisTask, isOpen } from "../eris/tasks";
import { endsIn } from "../eris/threads-mount";
import type { Row } from "../eris/turn-model";
import { windowInUse } from "../eris/visiting";
import { windowsOf } from "../shell/actions";
import type { DeskState } from "../shell/state";
import { showsApp } from "./own";
import type { Owned } from "./types";

/** How long after the work in a window ended she closes it. */
export const DONE_WITH_MS = 6000;

const APP = "app:";
/** The desk's own tools answer as this provider: no window is theirs. */
const DESK = "desk";

export interface Facts {
  /** Whether window `id` holds unsaved changes or a program still running. */
  unsaved(id: string): boolean;
}

export interface Place {
  task: ErisTask;
  row: Row;
}

const providerOf = (row: Row) =>
  row.kind === "app" && !row.os && row.key.startsWith(APP) ? row.key.slice(APP.length) : "";

/**
 * The places of line `line` that work in window `id`: those that name it or whose app shows in it,
 * else, when a place names another window of the same app, every place of that app.
 */
export function placesAt(s: DeskState, line: number, id: string): Place[] {
  const all = s.erisTasks
    .filter((t) => lineOf(t) === line)
    .flatMap((task) => (task.steps ?? []).map((row) => ({ task, row })));
  const named = all.filter(({ row }) => {
    const provider = providerOf(row);
    if (provider === DESK) return row.window === id;
    return endsIn(s, {
      ...(row.window ? { window: row.window } : {}),
      ...(provider ? { provider } : {}),
    })(id);
  });
  if (named.length) return named;
  return all.filter(({ row }) => {
    const provider = providerOf(row);
    return !!provider && provider !== DESK && showsApp(s, id, provider);
  });
}

/**
 * When window `id`, which line `owned.line` opened, is used up: a time on the desk's ticker, past
 * once it is. Undefined while it is not going to be as things stand.
 */
export function usedUpAt(s: DeskState, id: string, owned: Owned, facts: Facts): number | undefined {
  if (owned.kept || owned.moved) return undefined;
  const p = windowsOf(s).find((w) => w.id === id);
  if (!p || p.pinned || p.floating || p.fill || p.restore) return undefined;
  if (windowInUse(s) === id || s.islands.away?.line === owned.line) return undefined;
  const places = placesAt(s, owned.line, id);
  if (!places.length) return undefined;
  let at = 0;
  for (const { task, row } of places) {
    if (task.state !== "done" || row.state !== "done") return undefined;
    // The desk's own tools place and show a window: only an app's call makes something in it.
    if (row.kind === "app" && row.made) return undefined;
    at = Math.max(at, (task.endedAt ?? task.startedAt) + DONE_WITH_MS);
  }
  // A task that goes on from them may come back to the window; a part beside them has its own.
  const goesOn = s.erisTasks.some(
    (t) => lineOf(t) === owned.line && isOpen(t) && !t.part && !t.sums,
  );
  return goesOn || facts.unsaved(id) ? undefined : at;
}

/** Every window line `line` opened that the person did not make theirs and holds nothing unsaved. */
export function hersOf(s: DeskState, line: number, facts: Pick<Facts, "unsaved">): string[] {
  const here = new Map(windowsOf(s).map((w) => [w.id, w]));
  return Object.entries(s.islands.owned)
    .filter(([id, o]) => {
      const p = here.get(id);
      if (o.line !== line || o.kept || o.moved || !p) return false;
      if (p.pinned || p.floating || p.fill || p.restore) return false;
      return windowInUse(s) !== id && !facts.unsaved(id);
    })
    .map(([id]) => id);
}
