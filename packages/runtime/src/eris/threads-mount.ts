/**
 * The store's account of Eris's threads (ADR 0760, `threads.ts`), kept as her tasks, the work they
 * handed on and the desktop's windows change, and again whenever one has grown out, run back or
 * been cut long enough; nothing runs on the frame loop meanwhile. While a line of the talk line is
 * on its way into her or she reads it (`erisReading`), it holds still: a thread leaves her with her
 * errand's spark, once she has read the line. Each thread names the windows of the desktop in
 * front it ends on: its place's window, else each window that shows its app; a thread to an agent
 * ends on the agent itself, its floating profile, else its row on the agent bar, never on a window
 * of it (ADR 0770, after ADR 0766); any other with no window ends beside her. What draws the threads (`thread-canvas.ts`),
 * the frames they end on and the tags on them reads `erisThreads`; each draws as it moves on its
 * own frames, from `since`. A desk has one (`threadsOf`).
 */
import { windowsOf } from "../shell/actions";
import { agentOfView, windowShowing } from "../shell/agent-ref";
import type { ShellCtx } from "../shell/context";
import type { DeskState } from "../shell/state";
import { runFolders, windowsOnFolder } from "../shell/window-folders";
import { windowApps } from "../surface/placed";
import { handedGist } from "./agent-steps";
import { batonLabel } from "./thread-baton";
import { mountThreadCanvas } from "./thread-canvas";
import { Conductor, type ErisThread, type PlacedThread } from "./threads";
import { intensityOf, movesAt } from "./threads-settings";

type Ctx = Pick<ShellCtx, "store" | "ticker" | "reduced"> & Partial<Pick<ShellCtx, "runtime">>;
type CanvasCtx = Ctx & Partial<Pick<ShellCtx, "pages" | "held" | "attention">>;

/**
 * The windows of the desktop in front that `t` ends on: for an app, each that is the app's own
 * surface or holds one of its surfaces, as an errand finds them (`errand-targets.ts`).
 */
export function windowsFor(s: DeskState, t: ErisThread): string[] {
  return windowsOf(s)
    .map((w) => w.id)
    .filter(endsIn(s, t));
}

/**
 * Whether a window is one `t` ends on: its place's window, else each that is its app's own surface
 * or holds one of its surfaces. A window out of the canvas is asked the same (`outside-threads.ts`).
 */
export function endsIn(
  s: DeskState,
  t: Pick<ErisThread, "window" | "view" | "provider">,
): (id: string) => boolean {
  const one = t.window ?? (t.view ? windowShowing(s, t.view) : undefined);
  if (one) return (id) => id === one;
  const app = t.provider;
  if (!app) return () => false;
  const own = (id: string) => id === app || id.startsWith(`${app}/`) || id.startsWith(`${app}:`);
  return (id) => own(id) || windowApps(s, id).some(own);
}

/**
 * The Git and terminal windows on the folders `t`'s agent program works in (JN-06): its handed
 * tasks' runs, or for an agent she asks, every run of it under way.
 */
export function looksOf(s: DeskState, t: ErisThread): string[] {
  const ref = t.view ? agentOfView(t.view) : undefined;
  if (ref?.kind !== "local") return [];
  const runs = t.helpers
    ? new Set(s.helpers.flatMap((h) => (h.runId && t.helpers?.includes(h.id) ? [h.runId] : [])))
    : undefined;
  return windowsOnFolder(s, runFolders(s, ref.id, runs));
}

/** The kinds of thread that go to an agent: one she asks, and work she handed on. */
const TO_AGENT = new Set<ErisThread["kind"]>(["agent", "endue", "handed"]);

/** Whether `t` goes to an agent, which it meets at its face, not at a window (ADR 0770). */
export const toAgent = (t: Pick<ErisThread, "kind" | "view">): boolean =>
  !!t.view && TO_AGENT.has(t.kind);

/**
 * `t` with what it ends on in `s`: its windows, else, for an agent, its profile or its bar row; a
 * thread of handed work says what its agent does now or did (JN-02), and what its baton says while
 * it carries one (JN-03); an agent program's names the Git and terminal windows it works in (JN-06).
 */
export function placedOf(s: DeskState, t: ErisThread): PlacedThread {
  const agent = toAgent(t);
  const windows = agent ? [] : windowsFor(s, t);
  const gist = t.kind === "handed" && t.helpers ? handedGist(s, t.helpers) : undefined;
  const relay = batonLabel(s, t);
  const looks = looksOf(s, t).filter((id) => !windows.includes(id));
  const said = {
    ...t,
    ...(gist ? { gist } : {}),
    ...(relay ? { relay } : {}),
    ...(looks.length ? { looks } : {}),
  };
  if (!agent) return { ...said, windows };
  return { ...said, windows, on: s.floats.some((f) => f.view === t.view) ? "float" : "bar" };
}

/** Keep the store's `erisThreads`; returns its end. */
export function mountThreads(ctx: Ctx): () => void {
  const conductor = new Conductor();
  let timer: (() => void) | undefined;
  const update = () => {
    timer?.();
    timer = undefined;
    const s = ctx.store.get();
    // A line is on its way into her or she is reading it: what she does for it waits till she has.
    if (s.erisReading > 0) return;
    const now = ctx.ticker.now();
    const threads: PlacedThread[] = conductor
      // Calm or off, as with reduced motion, nothing grows out or runs back (ADR 0767).
      .update(
        s.erisTasks,
        s.helpers,
        now,
        !movesAt(intensityOf(ctx.runtime?.settings), ctx.reduced()),
      )
      .map((t) => placedOf(s, t));
    if (JSON.stringify(threads) !== JSON.stringify(s.erisThreads))
      ctx.store.set({ erisThreads: threads });
    const next = conductor.next();
    if (next !== undefined) timer = ctx.ticker.after(Math.max(0, next - now), update);
  };
  const off = ctx.store.watch(
    (s) => [
      s.erisTasks,
      s.helpers,
      s.wm.windows,
      s.floats,
      s.localSteps,
      s.windowFolders,
      s.lang,
      s.erisReading > 0,
    ],
    update,
  );
  update();
  return () => {
    off();
    timer?.();
    ctx.store.set({ erisThreads: [] });
  };
}

const desks = new WeakMap<object, () => void>();

/**
 * Mount the one account of them on `ctx`'s desk, if it has none yet, and the canvas that draws
 * them on `host` (`thread-canvas.ts`); returns their end.
 */
export function threadsOf(ctx: CanvasCtx, host?: HTMLElement): () => void {
  const had = desks.get(ctx.store);
  if (had) return had;
  const ends = [mountThreads(ctx), ...(host ? [mountThreadCanvas(host, ctx)] : [])];
  const once = () => {
    if (desks.get(ctx.store) !== once) return;
    desks.delete(ctx.store);
    for (const end of ends) end();
  };
  desks.set(ctx.store, once);
  return once;
}
