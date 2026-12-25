/**
 * Eris's tools that steer a task she handed out (ADR 0445, ADR 0764): stop it; add the person's
 * words to it (a queued task takes them into its task, a running one gets a follow-up in the same
 * session once its run ends, an ended one is continued by a new task); or hand it over to the other
 * program, which takes the rest with a baton. The scheduler (`delegation.ts`) keeps the queue.
 */
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { folderOf, followUp, handOver, sessionFor } from "./delegation-follow";
import {
  type Assignment,
  bad,
  fields,
  type Helper,
  type Job,
  sessionInUse,
} from "./delegation-tasks";
import { attachQueue, clearRevision } from "./worker-control";

export const STOP_TASK = "desk.eris.stop-task";
export const ADD_TO = "desk.eris.add-to-task";
export const HAND_OVER = "desk.eris.hand-over";
const ERIS = "agent:eris";
const HELPERS = "desk.eris.helpers";
const TEXT_MAX = 4000;

/** What a task admitted beyond its batch waits for, and how. */
export type Link = Partial<Pick<Job, "needs" | "takes" | "continues">>;

export interface Queue {
  /** Task `id`'s job while it has not ended. */
  live(id: string): Job | undefined;
  /** Whether a job has not started yet. */
  waiting(job: Job): boolean;
  /** Take a job that has not started out of the queue, ended as stopped; false once started. */
  unqueue(job: Job): boolean;
  /** Stop a started job's run. */
  halt(job: Job): Promise<void>;
  admit(tasks: Assignment[], links?: Link[]): unknown;
  update(id: string, patch: Partial<Helper>): void;
}

const idArg = { id: { type: "string", minLength: 1 } };

export function defineControl(ctx: ShellCtx, queue: Queue): () => void {
  const detach = attachQueue(ctx.store, queue);
  const { commands } = ctx.runtime;
  const { store } = ctx;
  const tr = (key: Parameters<typeof erisText>[1]) => erisText(store.get().lang, key);
  const only = (from: { caller?: string }, what: string) => {
    if (from.caller && from.caller !== ERIS && from.caller !== "palette")
      throw bad(`Only Eris and the person may ${what} these tasks.`);
  };
  const rowOf = (id: unknown) => {
    const row = store.get().helpers.find((r) => r.id === id);
    if (!row) throw bad(`No task ${String(id)}. Read ${HELPERS} for the ids.`);
    return row;
  };
  const busy = (row: Helper) => row.state === "queued" || row.state === "running";
  /** Stop `row`'s work: a queued task never starts; a running local task's program is stopped. */
  const stop = async (row: Helper, job: Job | undefined) => {
    if (!busy(row) || !job) return row.state;
    clearRevision(job);
    if (queue.unqueue(job)) return "stopped";
    if (row.source === "endue")
      throw bad(`Task ${row.id} went to an endue AI agent: it cannot be stopped from the desk.`);
    await queue.halt(job);
    return "stopping";
  };
  const offStop = commands.define(STOP_TASK, {
    title: () => tr("helpers.stopTask"),
    owner: "desk",
    agent: {
      description:
        "Stop one of Eris's delegated tasks by the id its receipt gave (batch-1-2). A queued task never starts; a running local task's program is stopped and its result says stopped. A task given to an endue AI agent cannot be stopped from here.",
      args: { type: "object", properties: idArg, required: ["id"], additionalProperties: false },
    },
    run: async (input, from) => {
      only(from, "stop");
      const row = rowOf(fields(input).id);
      return { id: row.id, state: await stop(row, queue.live(row.id)) };
    },
  });
  const text = (value: unknown, what: string) => {
    if (typeof value !== "string" || !value.trim() || [...value].length > TEXT_MAX)
      throw bad(`Give ${what} of 1 to ${TEXT_MAX} characters.`);
    return value.trim();
  };
  const offAdd = commands.define(ADD_TO, {
    title: () => tr("helpers.addTo"),
    owner: "desk",
    agent: {
      description:
        'Add the person\'s words to one of your delegated tasks (the id its receipt gave), for the same agent: a task not started yet takes them into its task; a running one gets them as a follow-up in the same session once its run ends, with the same access; an ended one is continued by a new task in its session. Use it for "Claude, fix the settings wording too".',
      args: {
        type: "object",
        properties: { ...idArg, text: { type: "string", minLength: 1, maxLength: TEXT_MAX } },
        required: ["id", "text"],
        additionalProperties: false,
      },
    },
    run: async (input, from) => {
      only(from, "add to");
      const { id, text: said } = fields(input);
      const row = rowOf(id);
      const words = text(said, "the words to add");
      const job = queue.live(row.id);
      if (job && queue.waiting(job)) {
        const task = `${job.row.task}\n\nThe person adds: ${words}`;
        if ([...task].length > 8000) throw bad(tr("helpers.tooLong"));
        job.row = { ...job.row, task };
        queue.update(row.id, { task });
        return { id: row.id, state: "queued", added: true };
      }
      const next = followUp(row, words);
      if (job) return queue.admit([next], [{ needs: [job], takes: "unstopped", continues: job }]);
      // An ended task: a new one in the session it worked in, else with its answer as before.
      const working = store.get().helpers.filter(busy);
      const runs = store.get().localRuns.filter((run) => run.state === "running");
      const clash = sessionInUse([next], working, runs, STOP_TASK);
      if (clash) throw bad(clash);
      if (next.session) return queue.admit([next]);
      const ended: Job = { row, needs: [], end: { state: row.state, text: row.text } };
      return queue.admit([next], [{ needs: [ended], takes: "any" }]);
    },
  });
  const offHand = commands.define(HAND_OVER, {
    title: () => tr("helpers.handOver"),
    owner: "desk",
    agent: {
      description:
        "Hand one of your delegated tasks over to the other program (to: claude or codex): it stops the task, like desk.eris.stop-task, and gives the rest to that program with a baton of what the first did (its session, the files it changed, its last words), in that program's session for the same project when it has one. text is the person's words for it; why, as in desk.eris.delegate.",
      args: {
        type: "object",
        properties: {
          ...idArg,
          to: { type: "string", enum: ["claude", "codex"] },
          text: { type: "string", minLength: 1, maxLength: 300 },
          why: { type: "string", minLength: 1, maxLength: 140 },
        },
        required: ["id", "to"],
        additionalProperties: false,
      },
    },
    run: async (input, from) => {
      only(from, "hand over");
      const { id, to, text: said, why } = fields(input);
      const row = rowOf(id);
      if (to !== "claude" && to !== "codex") throw bad("Hand it to claude or codex.");
      if (row.source === "local" && row.agent === to)
        throw bad(`Task ${row.id} is already ${row.name}'s: add to it with ${ADD_TO}.`);
      const words = said === undefined ? undefined : text(said, "the person's words").slice(0, 300);
      const reason = typeof why === "string" && why.trim() ? why.trim().slice(0, 140) : undefined;
      if (!store.get().localAgents.some((a) => a.id === to && a.program))
        throw bad(`${to} was not found on this computer.`);
      const local = ctx.bridge?.localAgents;
      const folder = await folderOf(row, local);
      const s = store.get();
      const running = new Set(s.localRuns.flatMap((r) => (r.sessionId ? [r.sessionId] : [])));
      const session = await sessionFor(local, to, row, folder, Date.now(), running);
      const job = queue.live(row.id);
      if (busy(row)) await stop(row, job);
      const first: Job = job ?? { row, needs: [], end: { state: row.state, text: row.text } };
      const next = handOver(row, to, session, words, reason);
      const receipt = await queue.admit([next], [{ needs: [first], takes: "any" }]);
      return { ...(receipt as object), from: row.id, ...(session ? { session } : {}) };
    },
  });
  return () => {
    detach();
    offStop();
    offAdd();
    offHand();
  };
}
