/**
 * The task panel and Eris's threads point at each other (ADR 0767). Pointing at a task in the panel,
 * or focusing it, lights the threads it has and dims the rest (`erisThreadLit`, set by
 * `shell/task-threads.ts`): a step lights the thread to its place, handed work the thread it runs
 * on. A press on a thread over the open desk, or on its chip, opens the panel at that task's step
 * (`erisThreadPicked`); over a thread the pointer shows it can be pressed. A drag that ends on a
 * thread, as a marquee does, opens nothing.
 */
import type { ShellCtx } from "../shell/context";
import { listen } from "../shell/dom";
import type { Point } from "./errand-thread";
import type { Way } from "./thread-draw";
import { pointOn, routeLength } from "./thread-way";
import type { ErisThread, PlacedThread } from "./threads";

/** What is pointed at, in the panel or on the desk: a task, one of its steps, or handed work. */
export interface ThreadPick {
  task?: number;
  /** A step's row key (`turn-model.ts`), as a thread names its `place`. */
  place?: string;
  /** A handed task's id, as the panel's `data-helper` and a thread's `helpers` name it. */
  helper?: string;
}

/** A thread pressed on the desk, counted, so the same one pressed again opens it again. */
export type Picked = ThreadPick & { n: number };

type Named = Pick<ErisThread, "task" | "place" | "helpers">;

/** Whether `thread` is what `pick` points at. */
export function matches(thread: Named, pick: ThreadPick): boolean {
  if (pick.helper) return thread.helpers?.includes(pick.helper) ?? false;
  return thread.task === pick.task && (!pick.place || thread.place === pick.place);
}

/** What a press on `thread` opens: its task's step, or the newest handed task on it. */
export function pickOf(thread: Named): ThreadPick {
  const helper = thread.helpers?.at(-1);
  return helper ? { task: thread.task, helper } : { task: thread.task, place: thread.place };
}

/** How near a thread a press picks it, and how far a press may move and still be one, in px. */
export const NEAR = 8;
const STILL = 4;
/** How far apart the points of a way are looked at. */
const STEP = 4;
/** What the desk is marked with while the pointer is over a thread. */
export const OVER_THREAD = "is-over-thread";

/** The way of `ways` nearest `p`, within `NEAR`. */
export function nearest<W extends Way>(ways: readonly W[], p: Point): W | undefined {
  let best: W | undefined;
  let least = NEAR;
  for (const way of ways) {
    const n = Math.max(2, Math.ceil(routeLength(way) / STEP));
    for (let i = 0; i <= n; i++) {
      const at = pointOn(way, i / n);
      const d = Math.hypot(at.x - p.x, at.y - p.y);
      if (d <= least) [least, best] = [d, way];
    }
  }
  return best;
}

/**
 * Listen on `host` for a press on a thread it draws (`drawn`, in its coordinates) or on a chip;
 * returns the end.
 */
export function mountThreadLink(
  host: HTMLElement,
  ctx: Pick<ShellCtx, "store">,
  drawn: () => readonly (Way & { thread: PlacedThread })[],
  reveal?: (window: string) => void,
): () => void {
  const open = (thread: Named) => {
    const n = (ctx.store.get().erisThreadPicked?.n ?? 0) + 1;
    ctx.store.set({ taskPanel: true, erisThreadPicked: { ...pickOf(thread), n } });
  };
  /** The open desk, as the pan finds it (`shell/Pan.ts`). */
  const bare = (target: EventTarget | null) =>
    target === host || (target instanceof Element && target.classList.contains("shell-glow"));
  const at = (e: MouseEvent): Point => {
    const r = host.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  let down: Point | undefined;
  const offs = [
    listen(host, "pointerdown", (e) => {
      down = at(e as PointerEvent);
    }),
    listen(host, "click", (e) => {
      const press = e as MouseEvent;
      const p = at(press);
      const moved = down && Math.hypot(p.x - down.x, p.y - down.y) > STILL;
      down = undefined;
      if (moved || press.shiftKey || press.metaKey || press.ctrlKey || press.altKey) return;
      const target = press.target instanceof Element ? press.target : null;
      const chip = target?.closest<HTMLElement>(".eris-thread-chip[data-thread]");
      // The chip at the screen's edge: what its way goes to, off the screen, comes into sight.
      if (chip?.dataset.window && reveal) {
        reveal(chip.dataset.window);
        return;
      }
      if (chip) {
        const thread = ctx.store.get().erisThreads.find((t) => t.id === chip.dataset.thread);
        if (thread) open(thread);
        return;
      }
      if (!bare(press.target)) return;
      const way = nearest(drawn(), p);
      if (way) open(way.thread);
    }),
    listen(host, "pointermove", (e) => {
      const move = e as PointerEvent;
      const over = bare(move.target) && nearest(drawn(), at(move)) !== undefined;
      host.classList.toggle(OVER_THREAD, over);
    }),
  ];
  return () => {
    for (const off of offs) off();
    host.classList.remove(OVER_THREAD);
  };
}
