/**
 * Eris's tasks (ADR 0728): every line she took to her loop, typed or heard, as one row while it runs
 * and for a while after. Turns now run side by side (ADR 0727), so her card, which follows the
 * newest, no longer shows them all: this list does, in the store, for the task panel
 * (`shell/task-panel.ts`) and for the person's words that name one ("2번 멈춰", `task-intent.ts`).
 * Each running task keeps a number from 1, the smallest free when it began, so a number said aloud
 * names the same task until it ends. Each task also keeps how it goes (ADR 0758): a row per app,
 * window or agent it went to, as her card's (`turn-model.ts`), the plan she gave
 * (`desk.eris.progress`), what she checked (`desk.eris.check`), the work she handed to other agents,
 * and her reply. A request she split (ADR 0781) keeps its parts as tasks of its line. Pure but for
 * `trackTask`, which writes the store.
 */
import type { BrainReply, BrainStep } from "../bridge/types";
import type { Called } from "../calls/shown";
import type { Passed } from "../friends/shown";
import { looksOf } from "../islands/looks";
import { showsThePerson } from "../islands/opens";
import type { ShellCtx } from "../shell/context";
import type { Store } from "../shell/state";
import { CHECK_COMMAND, mergeParts, type Part } from "./check";
import type { Helper } from "./delegation";
import { handedGoes } from "./handed";
import { mergePlan, type Plan, PROGRESS_COMMAND } from "./progress";
import { workerResults } from "./task-results";
import { componentOf, type Hint, type Row, TurnModel } from "./turn-model";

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
  /** The command of its latest call (`doing-words.ts`). */
  command?: string;
  /** How many calls it made. */
  calls: number;
  actionAt?: number;
  /** Its answer, the first line, once it ended in words. */
  answer?: string;
  /** Its answer, cut to `REPLY_MAX`, for the panel to unfold. */
  reply?: string;
  /** Where it went: a row per app, window or agent, in the order it first went there. */
  steps?: Row[];
  /** Her plan: how many steps, how many done, the step now (`desk.eris.progress`). */
  plan?: Plan;
  /** What she checked before saying it is done (`desk.eris.check`). */
  checked?: Part[];
  /** The batches of work it handed to other agents (`desk.eris.delegate`). */
  batches?: string[];
  /** The turn ended, but its workers are still running. */
  delegated?: boolean;
  /** The exact request that split, even if it followed another request. */
  splitBy?: number;
  deferred?: boolean;
  results?: string;
  /** Where an endue agent's row goes on: the conversation its answer named, by row key. */
  urls?: Record<string, string>;
  /** Her answer has begun. */
  answering?: boolean;
  /**
   * The line of work it is in (ADR 0779, `task-lines.ts`): the key of the task it follows, for a
   * task that runs after another in that one's session.
   */
  follows?: number;
  /**
   * A part of a request she split (ADR 0781, `task-split.ts`): the key of the line's first task,
   * and which part, from 1. Parts run side by side, each on a line of its own in the core.
   */
  part?: { of: number; i: number };
  /** The first task of a line she split: into how many parts. */
  parts?: number;
  /** It sums the line's parts up once they all ended: it follows the line, after every part. */
  sums?: boolean;
  /**
   * How many of its calls under way open a window for the person (`islands/opens.ts`): a window
   * that appears meanwhile is theirs, not an island's (ADR 0800).
   */
  shows?: number;
  /** What she and a friend's Eris said to each other for it (ADR 0963). */
  passed?: Passed;
  /** The telephone call she made for it, in words (ADR 0966). */
  called?: Called;
}

/** Ended tasks kept in the list. */
export const KEPT_ENDED = 5;
/** The most of an answer a task keeps. */
export const REPLY_MAX = 600;

export const isOpen = (t: ErisTask) => t.state === "running" || t.state === "waiting";

/** The key of the line `t` is in (ADR 0779): its first task's. */
export const lineOf = (t: ErisTask): number => t.part?.of ?? t.follows ?? t.key;

/** Whether `t` still goes: it is open, or work it handed to other agents is (its island shows). */
const going = (t: ErisTask, helpers: readonly Helper[]) => isOpen(t) || handedGoes(t, helpers);

/**
 * The smallest number no task that still goes has: an open one, or one whose handed work goes, as
 * its island still shows that number (ADR 0800).
 */
export function freeNumber(tasks: readonly ErisTask[], helpers: readonly Helper[] = []): number {
  const taken = new Set(tasks.filter((t) => going(t, helpers)).map((t) => t.n));
  let n = 1;
  while (taken.has(n)) n++;
  return n;
}

/**
 * The list with `task` added, ended tasks past `KEPT_ENDED` let go; the tasks of a line that still
 * goes, its handed work too, stay, as the line is named by its first.
 */
export function added(
  tasks: readonly ErisTask[],
  task: ErisTask,
  helpers: readonly Helper[] = [],
): ErisTask[] {
  const all = [...tasks, task];
  const lines = new Set(all.filter((t) => going(t, helpers)).map(lineOf));
  const ended = all.filter((t) => !going(t, helpers) && !lines.has(lineOf(t)));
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

/** Her word on her plan and her check are what she tells, not places she goes to. */
const own = (command: string) => command === PROGRESS_COMMAND || command === CHECK_COMMAND;

export interface TaskHandle {
  readonly key: number;
  named(turnId: string): void;
  step(step: BrainStep): void;
  /** An approval of one of its calls waits for the person, or no longer does. */
  needs(approvalId: string, waiting: boolean): void;
  /** What a call of `command` names, or that its answer says it failed (`TurnModel.hint`). */
  hint(command: string, hint: Hint, callId?: string): void;
  plan(plan: Plan): void;
  checked(parts: readonly Part[]): void;
  handed(batch: string): void;
  /** The conversation the row `row` goes on in. */
  url(row: string, url: string): void;
  /** Her answer began. */
  answering(): void;
  /** It joined line `line` (ADR 0779): it goes after the tasks in it, with the line's number. */
  join(line: number, n: number): void;
  /** She split it into `count` parts (ADR 0781). */
  split(count: number): void;
  end(reply: Pick<BrainReply, "text" | "reason">): void;
}

/** The line a new task joins, with that line's number (ADR 0779). */
export interface Joining {
  line: number;
  n: number;
  /** It is this part of the line, from 1, beside the others (ADR 0781). */
  part?: number;
  splitBy?: number;
  deferred?: boolean;
  /** It sums the line's parts up (ADR 0781). */
  sums?: boolean;
}

/** Where a new task stands in the line it joins. */
const placeOf = (joining: Joining): Partial<ErisTask> => ({
  ...(joining.part ? { part: { of: joining.line, i: joining.part } } : { follows: joining.line }),
  ...(joining.splitBy ? { splitBy: joining.splitBy } : {}),
  ...(joining.deferred ? { deferred: true } : {}),
  ...(joining.sums ? { sums: true } : {}),
});

/**
 * A new task of `line` in the store, and what its turn tells it; `joining`, the line it follows.
 * `looks` says which commands only look (`islands/looks.ts`): a call of any other marks its row as
 * one where she made something (`Row.made`). Without it no row is marked.
 */
export function trackTask(
  store: Pick<Store, "get" | "set" | "watch">,
  line: string,
  spoken: boolean,
  now: () => number,
  joining?: Joining,
  looks?: (command: string) => boolean,
): TaskHandle {
  const { erisTasks: tasks, helpers } = store.get();
  const key = Math.max(0, ...tasks.map((t) => t.key)) + 1;
  const model = new TurnModel(line.trim(), now());
  const waits = new Set<string>();
  const shows = new Set<string>();
  const task: ErisTask = {
    key,
    n: joining ? joining.n : freeNumber(tasks, helpers),
    line: line.trim(),
    spoken,
    state: "running",
    startedAt: now(),
    calls: 0,
    ...(joining ? placeOf(joining) : {}),
  };
  store.set((s) => ({ erisTasks: added(s.erisTasks, task, s.helpers) }));
  const change = (f: (t: ErisTask) => Partial<ErisTask>) =>
    store.set((s) => ({
      erisTasks: s.erisTasks.map((t) => (t.key === key ? { ...t, ...f(t) } : t)),
    }));
  /** A change while it is open; its rows as the model has them now. */
  const open = (f: (t: ErisTask) => Partial<ErisTask> = () => ({})) =>
    change((t) => (isOpen(t) ? { ...f(t), steps: model.rows() } : {}));
  let ended = false;
  return {
    key,
    named: (turnId) => change(() => ({ turnId })),
    step: (step) => {
      if (own(step.command)) return;
      if (showsThePerson(step.command)) {
        if (step.kind === "tool") shows.add(step.callId);
        else shows.delete(step.callId);
        change((t) => ((t.shows ?? 0) === shows.size ? {} : { shows: shows.size }));
      }
      model.step(step, now(), undefined, !!looks && step.kind === "tool" && !looks(step.command));
      if (step.kind !== "tool") return open();
      const work = ![
        "desk.eris.split",
        "desk.eris.delegate",
        "desk.eris.helpers",
        "desk.eris.after",
        "desk-tools",
      ].includes(step.command);
      open((t) => ({
        now: nowOf(step),
        command: step.command,
        calls: t.calls + 1,
        ...(work && t.actionAt === undefined ? { actionAt: now() } : {}),
      }));
    },
    needs: (approvalId, waiting) => {
      if (waiting) waits.add(approvalId);
      else waits.delete(approvalId);
      model.needs(approvalId, waiting);
      open(() => ({ state: waits.size ? "waiting" : "running" }));
    },
    hint: (command, hint, callId) => {
      model.hint(command, hint, callId);
      // A failure told after the turn ended still marks its row.
      change(() => ({ steps: model.rows() }));
    },
    plan: (plan) => open((t) => ({ plan: mergePlan(t.plan, plan) })),
    checked: (parts) => change((t) => ({ checked: mergeParts(t.checked ?? [], parts) })),
    handed: (batch) =>
      change((t) => (t.batches?.includes(batch) ? {} : { batches: [...(t.batches ?? []), batch] })),
    url: (row, url) => change((t) => ({ urls: { ...t.urls, [row]: url } })),
    answering: () => change((t) => (isOpen(t) && !t.answering ? { answering: true } : {})),
    join: (line, n) => change((t) => (isOpen(t) && line !== key ? { follows: line, n } : {})),
    split: (count) => change(() => ({ parts: count })),
    end: (receipt) => {
      if (ended) return;
      ended = true;
      workerResults(
        store,
        key,
        receipt,
        (waiting) =>
          open(() => ({
            delegated: true,
            state: waiting ? "waiting" : "running",
            answering: false,
          })),
        (reply, evidence) => {
          waits.clear();
          shows.clear();
          model.end(reply, now());
          change((t) => {
            if (!isOpen(t)) return {};
            const text = reply.text.trim();
            const answer = text.split("\n")[0]?.slice(0, 160);
            const chars = [...text];
            const kept = chars.length > REPLY_MAX ? `${chars.slice(0, REPLY_MAX).join("")}…` : text;
            return {
              state: endedAs(reply),
              ...(t.delegated ? { delegated: false } : {}),
              ...(evidence ? { results: evidence } : {}),
              endedAt: now(),
              steps: model.rows(),
              ...(answer ? { answer, reply: kept } : {}),
              ...(t.shows ? { shows: 0 } : {}),
            };
          });
        },
      );
    },
  };
}

/** A new task on the desk of `ctx`: its rows say where she made something (`islands/looks.ts`). */
export const trackOn = (
  ctx: Pick<ShellCtx, "store" | "ticker" | "runtime">,
  line: string,
  spoken: boolean,
  joining?: Joining,
): TaskHandle =>
  trackTask(
    ctx.store,
    line,
    spoken,
    () => ctx.ticker.now(),
    joining,
    looksOf(ctx.runtime.commands),
  );
