/**
 * Eris's tasks (ADR 0728): every line she took to her loop, typed or heard, as one row while it runs
 * and for a while after. Turns now run side by side (ADR 0727), so her card, which follows the
 * newest, no longer shows them all: this list does, in the store, for the task panel
 * (`shell/task-panel.ts`) and for the person's words that name one ("2번 멈춰", `task-intent.ts`).
 * Each running task keeps a number from 1, the smallest free when it began, so a number said aloud
 * names the same task until it ends. Pure but for `trackTask`, which writes the store.
 */
import type { BrainReply, BrainStep } from "../bridge/types";
import type { Store } from "../shell/state";
import { componentOf } from "./turn-model";

export type TaskState = "running" | "waiting" | "done" | "failed" | "stopped";

export interface ErisTask {
  /** The desk's own key for it, from 1 (a turn has no id until the core names it). */
  key: number;
  /** Its number while it runs: what the person says to name it. */
  n: number;
  /** The core's turn id once it is named: what `brain.stop` takes. */
  turnId?: string;
  line: string;
  spoken: boolean;
  state: TaskState;
  /** On the desk's ticker (`ctx.ticker.now()`), as its elapsed time is shown. */
  startedAt: number;
  endedAt?: number;
  /** What it works with now: the app or agent of its latest call, and the call's title. */
  now?: string;
  /** How many calls it made. */
  calls: number;
  /** Its answer, the first line, once it ended in words. */
  answer?: string;
}

/** Ended tasks kept in the list. */
export const KEPT_ENDED = 5;

export const isOpen = (t: ErisTask) => t.state === "running" || t.state === "waiting";

/** The smallest number no open task has. */
export function freeNumber(tasks: readonly ErisTask[]): number {
  const taken = new Set(tasks.filter(isOpen).map((t) => t.n));
  let n = 1;
  while (taken.has(n)) n++;
  return n;
}

/** The list with `task` added, ended tasks past `KEPT_ENDED` let go. */
export function added(tasks: readonly ErisTask[], task: ErisTask): ErisTask[] {
  const all = [...tasks, task];
  const ended = all.filter((t) => !isOpen(t));
  const drop = new Set(ended.slice(0, Math.max(0, ended.length - KEPT_ENDED)).map((t) => t.key));
  return all.filter((t) => !drop.has(t.key));
}

/** What a task does now, from a step of its turn. */
export function nowOf(step: BrainStep): string {
  const who = componentOf(step).name;
  return step.title && step.title !== who ? `${who} · ${step.title}` : who;
}

/** How a turn's end leaves its task. */
export function endedAs(reply: Pick<BrainReply, "text" | "reason">): TaskState {
  if (!reply.reason) return "done";
  return reply.reason === "stopped" ? "stopped" : "failed";
}

export interface TaskHandle {
  readonly key: number;
  named(turnId: string): void;
  step(step: BrainStep): void;
  waiting(on: boolean): void;
  end(reply: Pick<BrainReply, "text" | "reason">): void;
}

/** A new task of `line` in the store, and what its turn tells it. */
export function trackTask(
  store: Pick<Store, "get" | "set">,
  line: string,
  spoken: boolean,
  now: () => number,
): TaskHandle {
  const tasks = store.get().erisTasks;
  const key = Math.max(0, ...tasks.map((t) => t.key)) + 1;
  const task: ErisTask = {
    key,
    n: freeNumber(tasks),
    line: line.trim(),
    spoken,
    state: "running",
    startedAt: now(),
    calls: 0,
  };
  store.set((s) => ({ erisTasks: added(s.erisTasks, task) }));
  const change = (f: (t: ErisTask) => Partial<ErisTask>) =>
    store.set((s) => ({
      erisTasks: s.erisTasks.map((t) => (t.key === key ? { ...t, ...f(t) } : t)),
    }));
  return {
    key,
    named: (turnId) => change(() => ({ turnId })),
    step: (step) => {
      if (step.kind !== "tool") return;
      change((t) => (isOpen(t) ? { now: nowOf(step), calls: t.calls + 1 } : {}));
    },
    waiting: (on) => change((t) => (isOpen(t) ? { state: on ? "waiting" : "running" } : {})),
    end: (reply) =>
      change((t) => {
        if (!isOpen(t)) return {};
        const answer = reply.text.trim().split("\n")[0]?.slice(0, 160);
        return { state: endedAs(reply), endedAt: now(), ...(answer ? { answer } : {}) };
      }),
  };
}
