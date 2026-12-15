/**
 * The store's account of Eris's threads (ADR 0760, `threads.ts`), kept as her tasks, the work they
 * handed on and the desktop's windows change, and again whenever one has grown out, run back or
 * been cut long enough; nothing runs on the frame loop meanwhile. Each thread names the windows of
 * the desktop in front it ends on: its place's window, else each window that shows its app, else
 * the agent's window; none, and it ends beside her. What draws the threads, the frames they end on
 * and the tags on them reads `erisThreads`; each draws as it moves on its own frames, from `since`.
 * A desk has one (`threadsOf`).
 */
import { windowsOf } from "../shell/actions";
import { windowShowing } from "../shell/agent-ref";
import type { ShellCtx } from "../shell/context";
import type { DeskState } from "../shell/state";
import { windowApps } from "../surface/placed";
import { Conductor, type ErisThread, type PlacedThread } from "./threads";

type Ctx = Pick<ShellCtx, "store" | "ticker" | "reduced">;

/**
 * The windows of the desktop in front that `t` ends on: for an app, each that is the app's own
 * surface or holds one of its surfaces, as an errand finds them (`errand-targets.ts`).
 */
export function windowsFor(s: DeskState, t: ErisThread): string[] {
  const front = windowsOf(s);
  const one = t.window ?? (t.view ? windowShowing(s, t.view) : undefined);
  if (one) return front.some((w) => w.id === one) ? [one] : [];
  const app = t.provider;
  if (!app) return [];
  const own = (id: string) => id === app || id.startsWith(`${app}/`) || id.startsWith(`${app}:`);
  return front.filter((w) => own(w.id) || windowApps(s, w.id).some(own)).map((w) => w.id);
}

/** Keep the store's `erisThreads`; returns its end. */
export function mountThreads(ctx: Ctx): () => void {
  const conductor = new Conductor();
  let timer: (() => void) | undefined;
  const update = () => {
    timer?.();
    timer = undefined;
    const s = ctx.store.get();
    const now = ctx.ticker.now();
    const threads: PlacedThread[] = conductor
      .update(s.erisTasks, s.helpers, now, ctx.reduced())
      .map((t) => ({ ...t, windows: windowsFor(s, t) }));
    if (JSON.stringify(threads) !== JSON.stringify(s.erisThreads))
      ctx.store.set({ erisThreads: threads });
    const next = conductor.next();
    if (next !== undefined) timer = ctx.ticker.after(Math.max(0, next - now), update);
  };
  const off = ctx.store.watch((s) => [s.erisTasks, s.helpers, s.wm.windows], update);
  update();
  return () => {
    off();
    timer?.();
    ctx.store.set({ erisThreads: [] });
  };
}

const desks = new WeakMap<object, () => void>();

/** Mount the one account of them on `ctx`'s desk, if it has none yet; returns its end. */
export function threadsOf(ctx: Ctx): () => void {
  const had = desks.get(ctx.store);
  if (had) return had;
  const end = mountThreads(ctx);
  const once = () => {
    if (desks.get(ctx.store) !== once) return;
    desks.delete(ctx.store);
    end();
  };
  desks.set(ctx.store, once);
  return once;
}
