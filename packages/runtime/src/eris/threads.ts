/**
 * The threads of Eris's work (ADR 0760), worked out once for everything that draws them: one per
 * place each of her tasks goes to (an app, a window the desk's own command names, an agent she
 * asks; a task's row, `turn-model.ts`, so calls to one place share a thread and a light runs along
 * it each time) and one per piece of work a task handed to another agent. Each has the colour the
 * ADR gives it: gold for her own work, blue for handed work and the agents she asks, grey for a
 * task she is not speaking for now, amber while it waits for the person, red when it failed. A
 * thread grows out to its place, stays while she is at it, fades to `DONE_LEVEL` once that place is
 * done with, and runs back into her when its task ends; handed work that waits its turn is faint
 * and grey, with no light, and handed work that waits for the person's yes is amber (JN-04); a
 * stopped task's threads go at once and a failed one is cut, red, for `CUT_MS`. At most `MAX_THREADS` show: what waits for the person and
 * what failed first, then the task she speaks for. Pure but for what it remembers between updates:
 * when each thread began its phase and when each went. `threads-mount.ts` keeps the store's
 * `erisThreads` from it.
 */
import type { CmdFocus } from "@endue-ai/bridge";
import { ENDUE_AGENT_VIEW } from "../system/endue-ids";
import { LOCAL_VIEW } from "../system/local-ids";
import type { Helper } from "./delegation";
import { type ErisTask, isOpen } from "./tasks";
import type { Row, RowKind } from "./turn-model";

export type ThreadColour = "gold" | "blue" | "grey" | "amber" | "red";

/**
 * `out`: it grows from her to its place; `on`: she or the agent is at it; `waiting`: it waits for
 * the person; `faded`: done with while its task goes on, or handed work waiting its turn; `cut`: it failed; `back`: its task ended
 * and it runs back into her; `pulled`: its task was stopped and it goes at once.
 */
export type ThreadPhase = "out" | "on" | "waiting" | "faded" | "cut" | "back" | "pulled";

/** A thread with the windows of the desktop in front it ends on (`threads-mount.ts`). */
export interface PlacedThread extends ErisThread {
  windows: string[];
}

export interface ErisThread {
  /** Its task's key and its place: `3:app:endue.mail`, `3:handed:batch-3-1`. */
  id: string;
  task: number;
  /** A row's key (`turn-model.ts`), or `handed:<id>` for work the task handed on. */
  place: string;
  kind: RowKind | "handed";
  name: string;
  /** The app whose windows it ends on, for an app's row. */
  provider?: string;
  /** The window it ends on, when its place names one. */
  window?: string;
  /** The view that opens the agent's window, for an agent it goes to. */
  view?: string;
  colour: ThreadColour;
  phase: ThreadPhase;
  /** When it began this phase, on the desk's ticker. */
  since: number;
  /** How brightly the frame it ends on glows, 0 to 1. */
  level: number;
  /** Its calls so far: a light runs along it each time this grows. */
  calls: number;
  focus?: CmdFocus;
  gist?: string;
  /** Its task is the one she speaks for now: the newest that runs. */
  lead: boolean;
}

/** The most threads shown at once. */
export const MAX_THREADS = 6;
/** How long a thread takes to grow out to its place, as an errand's leg does (`errand.ts`). */
export const OUT_MS = 640;
/** How long a thread takes to run back into her once its task ended. */
export const BACK_MS = 640;
/** How long a stopped task's threads take to go. */
export const PULL_MS = 200;
/** How long a failed thread stays cut before it goes. */
export const CUT_MS = 4000;
/** How brightly a place done with, or a task she is not speaking for, keeps its frame lit. */
export const DONE_LEVEL = 0.4;

type Live = Omit<ErisThread, "since" | "phase"> & { phase: "on" | "waiting" | "faded" | "cut" };

const HANDED_BUSY = new Set<Helper["state"]>(["queued", "running"]);
const ROW_PHASE: Partial<Record<Row["state"], Live["phase"]>> = {
  working: "on",
  needs: "waiting",
  done: "faded",
  failed: "cut",
};

const viewOf = (source: "local" | "endue", agent: string) =>
  `${source === "local" ? LOCAL_VIEW : ENDUE_AGENT_VIEW}${agent}`;

function colourOf(phase: Live["phase"], blue: boolean, grey: boolean): ThreadColour {
  if (phase === "waiting") return "amber";
  if (phase === "cut") return "red";
  if (grey) return "grey";
  return blue ? "blue" : "gold";
}

function levelOf(phase: ThreadPhase, colour: ThreadColour): number {
  if (phase === "back" || phase === "pulled") return 0;
  return phase === "faded" || colour === "grey" ? DONE_LEVEL : 1;
}

/** The thread of `row` of task `t`, if the row has one now. */
function rowThread(t: ErisTask, row: Row, lead: boolean): Live | undefined {
  const phase = ROW_PHASE[row.state];
  if (!phase) return undefined;
  const blue = row.kind === "agent" || row.kind === "endue";
  const colour = colourOf(phase, blue, isOpen(t) && !lead);
  const view = row.agent && blue ? viewOf(row.kind === "agent" ? "local" : "endue", row.agent) : "";
  const provider = row.kind === "app" ? row.key.slice("app:".length) : "";
  return {
    id: `${t.key}:${row.key}`,
    task: t.key,
    place: row.key,
    kind: row.kind,
    name: row.name,
    ...(provider ? { provider } : {}),
    ...(row.window ? { window: row.window } : {}),
    ...(view ? { view } : {}),
    colour,
    phase,
    level: levelOf(phase, colour),
    calls: row.calls,
    ...(row.focus ? { focus: row.focus } : {}),
    ...(row.gist ? { gist: row.gist } : {}),
    lead,
  };
}

/** How handed work `h` stands as a thread: under way, waiting its turn, or for the person. */
function handedPhase(h: Helper): Live["phase"] | undefined {
  if (h.state === "needs_input") return "waiting";
  if (!HANDED_BUSY.has(h.state)) return undefined;
  if (h.waiting === "baton" || h.waiting === "approval") return "waiting";
  return h.waiting === "turn" ? "faded" : "on";
}

/** The thread of work `h` that task `t` handed on, while it runs or waits. */
function handedThread(t: ErisTask, h: Helper, lead: boolean): Live | undefined {
  const phase = handedPhase(h);
  if (!phase) return undefined;
  const colour = colourOf(phase, true, (isOpen(t) && !lead) || phase === "faded");
  return {
    id: `${t.key}:handed:${h.id}`,
    task: t.key,
    place: `handed:${h.id}`,
    kind: "handed",
    name: h.name,
    view: viewOf(h.source, h.agent),
    colour,
    phase,
    level: levelOf(phase, colour),
    calls: 1,
    lead,
  };
}

/** The threads that tasks `tasks` and their handed work `helpers` have now, before time counts. */
export function liveThreads(tasks: readonly ErisTask[], helpers: readonly Helper[]): Live[] {
  const open = tasks.filter(isOpen);
  const leadKey = open.length ? Math.max(...open.map((t) => t.key)) : undefined;
  return tasks.flatMap((t) => {
    const lead = t.key === leadKey;
    // An ended task keeps only what failed in it, cut; the rest runs back into her.
    const rows = (t.steps ?? []).filter(
      (r) => isOpen(t) || (t.state === "failed" && r.state === "failed"),
    );
    const handed = t.batches?.length ? helpers.filter((h) => t.batches?.includes(h.batch)) : [];
    return [
      ...rows.map((r) => rowThread(t, r, lead)),
      ...handed.map((h) => handedThread(t, h, lead)),
    ].filter((x): x is Live => x !== undefined);
  });
}

interface Kept {
  thread: ErisThread;
  /** It went: it runs back (or is pulled) into her until it is let go. */
  gone: boolean;
  /** Cut long enough: not shown again while it stays cut. */
  over: boolean;
}

const RANK: Record<ThreadPhase, number> = {
  waiting: 0,
  cut: 1,
  out: 2,
  on: 2,
  faded: 3,
  back: 4,
  pulled: 4,
};

/** What the threads are at each update, remembering when each began its phase and when each went. */
export class Conductor {
  #kept = new Map<string, Kept>();

  /**
   * The threads to draw at `now`: at most `MAX_THREADS`, in the order each first showed. With
   * `reduced` motion nothing grows or runs back: a thread is there or not.
   */
  update(
    tasks: readonly ErisTask[],
    helpers: readonly Helper[],
    now: number,
    reduced = false,
  ): ErisThread[] {
    const live = liveThreads(tasks, helpers);
    const ids = new Set(live.map((t) => t.id));
    for (const t of live) this.#keep(t, now, reduced);
    const stopped = new Set(tasks.filter((t) => t.state === "stopped").map((t) => t.key));
    for (const [id, kept] of this.#kept) {
      if (ids.has(id)) continue;
      const { thread } = kept;
      if (!kept.gone) {
        // A cut thread does not run back: it was cut.
        if (thread.phase === "cut" || reduced) {
          this.#kept.delete(id);
          continue;
        }
        kept.gone = true;
        const phase = stopped.has(thread.task) ? "pulled" : "back";
        kept.thread = { ...thread, phase, since: now, level: 0 };
      }
      const ms = kept.thread.phase === "pulled" ? PULL_MS : BACK_MS;
      if (now - kept.thread.since >= ms) this.#kept.delete(id);
    }
    const shown = [...this.#kept.values()].filter((k) => !k.over).map((k) => k.thread);
    const first = [...shown]
      .sort(
        (a, b) =>
          RANK[a.phase] - RANK[b.phase] || Number(b.lead) - Number(a.lead) || b.task - a.task,
      )
      .slice(0, MAX_THREADS);
    return shown.filter((t) => first.includes(t));
  }

  /** When an update with nothing else changed would next give other threads, if one would. */
  next(): number | undefined {
    const at = [...this.#kept.values()].flatMap(({ thread, gone, over }) => {
      if (gone) return [thread.since + (thread.phase === "pulled" ? PULL_MS : BACK_MS)];
      if (thread.phase === "out") return [thread.since + OUT_MS];
      return thread.phase === "cut" && !over ? [thread.since + CUT_MS] : [];
    });
    return at.length ? Math.min(...at) : undefined;
  }

  #keep(t: Live, now: number, reduced: boolean): void {
    const kept = this.#kept.get(t.id);
    if (!kept || kept.gone) {
      const phase = t.phase === "on" && !reduced ? "out" : t.phase;
      this.#kept.set(t.id, { thread: { ...t, phase, since: now }, gone: false, over: false });
      return;
    }
    const was = kept.thread;
    let phase: ThreadPhase = t.phase;
    let since = was.phase === t.phase ? was.since : now;
    // Still growing out to a place she is at: it gets there first.
    if (was.phase === "out" && t.phase === "on") {
      const there = was.since + OUT_MS;
      phase = now >= there ? "on" : "out";
      since = now >= there ? there : was.since;
    }
    kept.thread = { ...t, phase, since };
    kept.over = phase === "cut" && now - since >= CUT_MS;
  }
}
