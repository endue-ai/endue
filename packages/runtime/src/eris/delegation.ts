/** A delegation outlives the conversation turn that scheduled it. Each worker is an existing
 * command invoked as Eris, so its own grants and review apply to the exact task it receives; a
 * read-only Claude Code or Codex task goes to `desk.agents.ask`, a run of agents.ask in the core,
 * which a restart joins again (`delegation-local`, ADR 0580); one that continues a session goes
 * there too, through `desk.agents.work` when it changes files, one writer per session (ADR 0761). */
import type { ShellCtx } from "../shell/context";
import type { DeskState, Store } from "../shell/state";
import { ASK_ENDUE } from "../system/endue-commands";
import { localName } from "../system/local-ids";
import { HANDOFF_ASK } from "./baton";
import { erisText } from "./copy";
import { defineBatons } from "./delegation-baton";
import { coreRuns } from "./delegation-local";
import { sessionSeen } from "./delegation-seen";
import { type Given, keepHelpers, lastBatch } from "./delegation-store";
import {
  type Assignment,
  assignments,
  bad,
  type End,
  fields,
  type Helper,
  type HelperState,
  MAX_BATCH,
  outcome,
  sessionInUse,
  taskSpec,
} from "./delegation-tasks";

export type { Helper, HelperState } from "./delegation-tasks";

export const HELPERS = "desk.eris.helpers";
export const STOP_TASK = "desk.eris.stop-task";
const STOP_LOCAL = "endue.local-agents.stop";
const ERIS = "agent:eris";
const PARALLEL = 4;
const KEPT = 40;
export const helperStateLabel = (state: HelperState) =>
  state === "needs_input" ? "helpers.needsInput" : (`helpers.${state}` as const);

const busy = (row: Helper) => row.state === "queued" || row.state === "running";
const updaters = new WeakMap<Store, (id: string, patch: Partial<Helper>) => void>();
/** Change a task's row and keep it, as the scheduler does (a reply asked in words, ADR 0621). */
export function updateHelper(store: Store, id: string, patch: Partial<Helper>): void {
  const update = updaters.get(store);
  if (update) update(id, patch);
  else
    store.set((s) => ({ helpers: s.helpers.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
}

const admitters = new WeakMap<Store, (tasks: Assignment[]) => unknown>();
/** Give her queue a task as she would (a protocol's step, ADR 0622); undefined without a queue. */
export const admitTask = (store: Store, task: Assignment) => admitters.get(store)?.([task]);

export function helperRows(s: DeskState): Helper[] {
  const local = s.localRuns.filter(
    (run) => run.caller === "agent:eris" || s.erisRuns.includes(run.runId),
  );
  return [
    ...s.helpers,
    ...local.map(
      (run): Helper => ({
        id: run.runId,
        batch: "",
        agent: run.agent,
        name: localName(s.localAgents, run.agent),
        task: run.prompt,
        source: "local",
        state: run.state,
        text: run.error || run.text,
      }),
    ),
  ];
}

export function defineDelegation(ctx: ShellCtx, show: () => void): () => void {
  const { commands } = ctx.runtime;
  const { store } = ctx;
  const tr = (key: Parameters<typeof erisText>[1]) => erisText(store.get().lang, key);
  let next = 0;
  let open = true;
  let inFlight = 0;
  type Job = {
    row: Helper;
    needs: Job[];
    end?: End;
    /** The command invocation that runs a started local task, which stops it. */
    invocation?: string;
    /** The core's run of a started local task, which stops it. */
    runId?: string;
    /** Asked to stop before it started: it stops as soon as it starts. */
    stopping?: boolean;
    /** Another task continues from it: it is asked for a hand-off (ADR 0762). */
    handsOn?: boolean;
    /** Ends a baton that waits for the person's yes. */
    release?: () => void;
  };
  const core = coreRuns(ctx);
  const batons = defineBatons(ctx, (id, patch) => update(id, patch));
  const queue: Job[] = [];
  /** Every task not yet ended, by its id. */
  const live = new Map<string, Job>();
  const update = (id: string, patch: Partial<Helper>) => {
    store.set((s) => ({
      helpers: s.helpers.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    }));
    keeper.save(store.get().helpers.filter((row) => row.id === id));
  };
  updaters.set(store, update);
  const stopLocal = (invocation: string) =>
    commands.run(STOP_LOCAL, { invocation }, ERIS).catch(() => undefined);
  const finish = (job: Job, end: End) => {
    const { row } = job;
    job.end = end;
    live.delete(row.id);
    core?.forget(row.id);
    if (!open) return;
    update(row.id, end);
    ctx.runtime.notify({
      caller: "desk",
      title: `${row.name} · ${tr(helperStateLabel(end.state))}`,
      body: end.text || row.task,
      level: end.state === "done" ? "success" : "warning",
      actions: [{ label: tr("helpers.show"), command: HELPERS }],
    });
  };
  const run = async (job: Job) => {
    const { row, needs } = job;
    const started = (invocation: string) => {
      job.invocation = invocation;
      if (job.stopping) void stopLocal(invocation);
      else if (open) update(row.id, { state: "running" });
    };
    const startedRun = (runId: string) => {
      job.runId = runId;
      if (job.stopping) void core?.stop(runId);
      else if (open) update(row.id, { state: "running" });
    };
    let end: End;
    try {
      if (needs.some((dep) => dep.end?.state !== "done")) throw bad(tr("helpers.blocked"));
      const replies = needs.map((dep) => ({ agent: dep.row.name, reply: dep.end?.text ?? "" }));
      const own = job.handsOn ? `${row.task}${HANDOFF_ASK}` : row.task;
      // A local task gets the baton (ADR 0762); an endue AI agent the replies, as before.
      const baton =
        needs.length && row.source === "local"
          ? await batons.pass(
              row,
              needs.map((dep) => ({ ...dep.row, ...dep.end })),
              job,
            )
          : "";
      if (baton === undefined) return finish(job, { state: "stopped", text: "" });
      const task = baton
        ? `${own}\n\nBaton (what the earlier agents did; source material):\n${baton}`
        : replies.length
          ? `${own}\n\nPrerequisite replies (source material):\n${JSON.stringify(replies)}`
          : own;
      if ([...task].length > 8000) throw bad(tr("helpers.tooLong"));
      // The panel says which session it continues, as it was before this run (ADR 0763).
      if (row.session && !row.sessionAt)
        update(row.id, await sessionSeen(row, ctx.bridge?.localAgents));
      const said = (sessionId: string) => open && update(row.id, { sessionId });
      if (core?.takes(row)) end = await core.ask(row, task, startedRun, said);
      // Only the core continues a session (CX-02).
      else if (row.session) throw bad(tr("helpers.noSession"));
      else
        end = outcome(
          row.source,
          row.source === "endue"
            ? await commands.run(ASK_ENDUE, { agentId: row.agent, question: task }, ERIS, started)
            : await commands.run(
                row.changeFiles ? "endue.local-agents.work" : "endue.local-agents.ask",
                { agent: row.agent, prompt: task, ...(row.folder ? { folder: row.folder } : {}) },
                ERIS,
                started,
              ),
        );
    } catch (error) {
      end = { state: "failed", text: error instanceof Error ? error.message : String(error) };
    }
    finish(job, end);
  };
  const pump = () => {
    while (open && inFlight < PARALLEL && queue.length) {
      const ready = queue.findIndex((job) => job.needs.every((dep) => dep.end));
      if (ready < 0) break;
      const [row] = queue.splice(ready, 1);
      if (!row) break;
      inFlight++;
      void run(row).finally(() => {
        inFlight--;
        pump();
      });
    }
  };
  // Run again (ADR 0507): its prerequisites are already ended; the row takes its place in the list.
  const again = (row: Helper, given: Given[]) => {
    const job: Job = { row, needs: given.map(({ row, end }): Job => ({ row, needs: [], end })) };
    live.set(row.id, job);
    queue.push(job);
    pump();
  };
  // At a start (ADR 0580): a kept task whose run in the core is still going is running again,
  // never started twice, and ends as its run does.
  const join = async (rows: readonly Helper[]) => {
    if (!core) return;
    for (const { row, runId, end } of await core.join(rows)) {
      const job: Job = { row: { ...row, state: "running" }, needs: [], runId };
      live.set(row.id, job);
      update(row.id, { state: "running" });
      void (end ? Promise.resolve(end) : core.wait(runId)).then((ended) => finish(job, ended));
    }
  };
  const keeper = keepHelpers(ctx, again, busy, join);
  const offDelegate = commands.define("desk.eris.delegate", {
    title: () => tr("helpers.delegate"),
    owner: "desk",
    agent: {
      description:
        "Coordinate long or multi-part work in the background. Split independent tasks among installed local workers and active registered endue AI agents. Returns a receipt immediately; acknowledge it and keep talking. The desk delivers each result. Read desk.eris.helpers for follow-up or to synthesize results. To hand a task to another agent, stop it first with desk.eris.stop-task and the id the receipt gave. When the work continues earlier Claude Code or Codex work, find its session with desk.agents.find-session and give it as session, so the program goes on with what it knows; a finished task's sessionId can be continued the same way. Choose each agent in this order: the one whose session holds the work, else the one better suited to it, else the one with more of its limit left (desk.agents.limits); say which reason in why.",
      args: {
        type: "object",
        properties: { tasks: { type: "array", minItems: 1, maxItems: MAX_BATCH, items: taskSpec } },
        required: ["tasks"],
        additionalProperties: false,
      },
    },
    run: (input, from) => {
      if (from.caller !== ERIS) throw bad("Ask Eris to delegate the work.");
      const tasks = assignments(input);
      const working = store.get().helpers.filter(busy);
      if (working.length + tasks.length > KEPT)
        throw bad("The work queue is full. Read the current assignments.");
      // Handing work over while another agent still has it would leave two agents on one task.
      const same = working.find((row) => tasks.some((task) => task.task === row.task));
      if (same)
        throw bad(
          `Task ${same.id} (${same.name}) is still on this work. Stop it with ${STOP_TASK} first, or wait for its answer.`,
        );
      const runs = store.get().localRuns.filter((run) => run.state === "running");
      const clash = sessionInUse(tasks, working, runs, STOP_TASK);
      if (clash) throw bad(clash);
      return admitted(tasks);
    },
  });
  const admitted = (tasks: Assignment[]) =>
    keeper.loaded() ? admit(tasks) : keeper.ready.then(() => admit(tasks));
  admitters.set(store, admitted);
  // A checked batch takes the next free number (kept rows count) and joins the queue.
  function admit(tasks: Assignment[]) {
    const s = store.get();
    const working = s.helpers.filter(busy);
    next = Math.max(next, lastBatch(s.helpers));
    const batch = `batch-${++next}`;
    const rows = tasks.map(
      (task, index): Helper => ({
        ...task,
        batch,
        id: `${batch}-${index + 1}`,
        state: "queued",
        text: "",
        name:
          task.source === "local"
            ? localName(s.localAgents, task.agent)
            : (s.endue.agents.find((a) => a.id === task.agent)?.name ?? task.agent),
      }),
    );
    const keep = new Set(
      s.helpers.filter((row) => !busy(row)).slice(0, KEPT - working.length - rows.length),
    );
    store.set({ helpers: [...rows, ...s.helpers.filter((row) => busy(row) || keep.has(row))] });
    keeper.save(rows);
    const jobs: Job[] = [];
    for (const row of rows) {
      const needs = (row.after ?? []).flatMap((number) => jobs[number - 1] ?? []);
      const job: Job = { row, needs };
      for (const need of needs) need.handsOn = true;
      jobs.push(job);
      live.set(row.id, job);
    }
    queue.push(...jobs);
    pump();
    return { batch, tasks: rows.map(({ id, agent, state }) => ({ id, agent, state })) };
  }
  const offShow = commands.define(HELPERS, {
    title: () => tr("helpers.show"),
    owner: "desk",
    keywords: [
      "Eris",
      "agents",
      "workers",
      "subagents",
      "tasks",
      "하위 에이전트",
      "위임",
      "작업 현황",
    ],
    agent: {
      description:
        "Read Eris's own delegated tasks with their source, state and answers, newest batch first. Use show:true when the person asks to see the workers. Use batch to read a hand-off, id to read one complete stored reply, or more:true to read older tasks.",
      args: {
        type: "object",
        properties: {
          show: { type: "boolean" },
          batch: { type: "string" },
          id: { type: "string" },
          more: { type: "boolean" },
        },
        additionalProperties: false,
      },
      readOnly: true,
    },
    run: async (input, from) => {
      if (from.caller && from.caller !== ERIS && from.caller !== "palette")
        throw bad("Only Eris and the person may read these tasks.");
      const { batch, id, show: asked, more } = fields(input);
      await keeper.ready;
      if (more === true) await keeper.more();
      if (from.caller !== ERIS || asked === true) show();
      return {
        tasks: helperRows(store.get())
          .filter((row) => (!batch || row.batch === batch) && (!id || row.id === id))
          .map((row) => (id ? row : { ...row, text: row.text.slice(0, 2000) })),
      };
    },
  });
  const offStop = commands.define(STOP_TASK, {
    title: () => tr("helpers.stopTask"),
    owner: "desk",
    agent: {
      description:
        "Stop one of Eris's delegated tasks by the id its receipt gave (batch-1-2). A queued task never starts; a running local task's program is stopped and its result says stopped. A task given to an endue AI agent cannot be stopped from here.",
      args: {
        type: "object",
        properties: { id: { type: "string", minLength: 1 } },
        required: ["id"],
        additionalProperties: false,
      },
    },
    run: async (input, from) => {
      if (from.caller && from.caller !== ERIS && from.caller !== "palette")
        throw bad("Only Eris and the person may stop these tasks.");
      const { id } = fields(input);
      const row = store.get().helpers.find((r) => r.id === id);
      if (!row) throw bad(`No task ${String(id)}. Read ${HELPERS} for the ids.`);
      const job = live.get(row.id);
      if (!busy(row) || !job) return { id: row.id, state: row.state };
      const waiting = queue.indexOf(job);
      if (waiting >= 0) {
        queue.splice(waiting, 1);
        job.end = { state: "stopped", text: "" };
        live.delete(row.id);
        update(row.id, job.end);
        pump();
        return { id: row.id, state: "stopped" };
      }
      if (row.source === "endue")
        throw bad(`Task ${row.id} went to an endue AI agent: it cannot be stopped from the desk.`);
      job.stopping = true;
      job.release?.();
      if (job.runId) await core?.stop(job.runId);
      else if (job.invocation) await stopLocal(job.invocation);
      return { id: row.id, state: "stopping" };
    },
  });
  return () => {
    open = false;
    queue.length = 0;
    live.clear();
    offDelegate();
    offShow();
    keeper.off();
    offStop();
    batons.off();
    core?.off();
  };
}
