/** A delegation outlives the conversation turn that scheduled it. Each worker is an existing
 * command invoked as Eris, so its own grants and review apply to the exact task it receives; a
 * read-only Claude Code or Codex task goes to `desk.agents.ask`, a run of agents.ask in the core,
 * which a restart joins again (`delegation-local`, ADR 0580); one that continues a session goes
 * there too, through `desk.agents.work` when it changes files, one writer per session (ADR 0761). */
import type { ShellCtx } from "../shell/context";
import type { Store } from "../shell/state";
import { ASK_ENDUE } from "../system/endue-commands";
import { localName } from "../system/local-ids";
import { HANDOFF_ASK } from "./baton";
import { erisText } from "./copy";
import { defineBatons } from "./delegation-baton";
import { defineControl, type Link, STOP_TASK } from "./delegation-control";
import { continuing } from "./delegation-follow";
import { listHelpers } from "./delegation-list";
import { coreRuns } from "./delegation-local";
import { scheduler } from "./delegation-queue";
import { helperRows } from "./delegation-rows";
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
  type Job,
  MAX_BATCH,
  outcome,
  passes,
  patched,
  sessionInUse,
  taskSpec,
  type Waiting,
} from "./delegation-tasks";
import { activeWorker as busy } from "./task-results";
import { revise } from "./worker-control";

export type { Helper, HelperState, Waiting } from "./delegation-tasks";

export const HELPERS = "desk.eris.helpers";
export { STOP_TASK };

const STOP_LOCAL = "endue.local-agents.stop";
const ERIS = "agent:eris";

const KEPT = 40;
export const helperStateLabel = (state: HelperState) =>
  state === "needs_input" ? "helpers.needsInput" : (`helpers.${state}` as const);
const WAIT_LABEL = {
  turn: "helpers.waitTurn",
  baton: "helpers.waitBaton",
  approval: "helpers.waitApproval",
} as const;
/** How a task's row stands in words: which wait, while it waits to start (JN-04). */
export const helperLabel = (row: Pick<Helper, "state" | "waiting">) =>
  row.waiting && row.state === "queued" ? WAIT_LABEL[row.waiting] : helperStateLabel(row.state);

const updaters = new WeakMap<Store, (id: string, patch: Partial<Helper>) => void>();
/** Change a task's row and keep it, as the scheduler does (a reply asked in words, ADR 0621). */
export function updateHelper(store: Store, id: string, patch: Partial<Helper>): void {
  const update = updaters.get(store);
  if (update) update(id, patch);
  else store.set((s) => ({ helpers: s.helpers.map((r) => (r.id === id ? patched(r, patch) : r)) }));
}

const admitters = new WeakMap<Store, (tasks: Assignment[]) => unknown>();
/** Give her queue a task as she would (a protocol's step, ADR 0622); undefined without a queue. */
export const admitTask = (store: Store, task: Assignment) => admitters.get(store)?.([task]);

export { helperRows } from "./delegation-rows";

export function defineDelegation(ctx: ShellCtx, show: () => void): () => void {
  const { commands } = ctx.runtime;
  const { store } = ctx;
  const tr = (key: Parameters<typeof erisText>[1]) => erisText(store.get().lang, key);
  let next = 0;
  let open = true;

  const core = coreRuns(ctx);

  /** Every task not yet ended, by its id. */
  const live = new Map<string, Job>();
  const set = (id: string, patch: Partial<Helper>) =>
    store.set((s) => ({
      helpers: s.helpers.map((row) =>
        row.id === id ? patched(row, patch, ctx.ticker.now()) : row,
      ),
    }));
  const update = (id: string, patch: Partial<Helper>) => {
    set(id, patch);
    keeper.save(store.get().helpers.filter((row) => row.id === id));
  };
  /** Say what a task that has not started waits for (JN-04): in the store only, never kept. */
  const wait = (id: string, waiting?: Waiting) => {
    if (open && store.get().helpers.find((row) => row.id === id)?.waiting !== waiting)
      set(id, { waiting });
  };
  const batons = defineBatons(ctx, update, wait);

  const stopLocal = (invocation: string) =>
    commands.run(STOP_LOCAL, { invocation }, ERIS).catch(() => undefined);
  const failed = (text: string): End => ({ state: "failed", text });
  const finish = (job: Job, end: End) => {
    const { row } = job;
    if (!open) return;
    if (revise(job, end, update)) {
      queue.push(job);
      return;
    }
    if (end.state === "needs_input" && row.source === "endue") {
      slots.question(job);
    } else {
      job.end = end;
      live.delete(row.id);
      core?.forget(row.id);
    }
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
    const { needs } = job;
    let { row } = job;
    const started = (invocation: string) => {
      job.invocation = invocation;
      if (job.stopping) void stopLocal(invocation);
      else if (open) update(row.id, { state: "running" });
    };
    const startedRun = (runId: string) => {
      job.runId = runId;
      if (job.stopping) void core?.stop(runId);
      else if (open) update(row.id, { state: "running", runId });
    };
    let end: End;
    wait(row.id);
    try {
      if (needs.some((dep) => !passes(job.takes, dep.end?.state)))
        return finish(
          job,
          job.takes ? { state: "stopped", text: "" } : failed(tr("helpers.blocked")),
        );
      // A follow-up goes on in the session its task worked in, which knows the work (ADR 0764).
      if (job.continues) row = job.row = continuing(row, job.continues, update);
      const same = Boolean(job.continues && row.session);
      const replies = needs.map((dep) => ({ agent: dep.row.name, reply: dep.end?.text ?? "" }));
      const own = job.handsOn ? `${row.task}${HANDOFF_ASK}` : row.task;
      // A local task gets the baton (ADR 0762); an endue AI agent the replies, as before.
      let baton = "";
      if (needs.length && row.source === "local" && !same) {
        const resume = slots.park(job);
        const passed = await batons.pass(
          row,
          needs.map((dep) => ({ ...dep.row, ...dep.end })),
          job,
        );
        if (passed === undefined || job.stopping || !open)
          return finish(job, { state: "stopped", text: "" });
        baton = passed;
        await resume();
        if (job.stopping || !open) return finish(job, { state: "stopped", text: "" });
      }
      const task = baton
        ? `${own}\n\nBaton (what the earlier agents did; source material):\n${baton}`
        : replies.length && !same
          ? `${own}\n\nPrerequisite replies (source material):\n${JSON.stringify(replies)}`
          : own;
      if ([...task].length > 8000) throw bad(tr("helpers.tooLong"));
      // The panel says which session it continues, as it was before this run (ADR 0763).
      if (row.session && !row.sessionAt)
        update(row.id, await sessionSeen(row, ctx.bridge?.localAgents));
      const said = (sessionId: string) => open && update(row.id, { sessionId });
      // Work that changes files starts once the person approves it (ADR 0621).
      if (row.changeFiles && row.source === "local") wait(row.id, "approval");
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
      end = failed(error instanceof Error ? error.message : String(error));
    }
    finish(job, end);
  };
  const slots = scheduler(store, run, wait);
  const { queue, pump } = slots;
  updaters.set(store, (id, patch) => {
    const job = live.get(id);
    const state = patch.state;
    if (job && state && state !== "running" && state !== "queued" && state !== "needs_input") {
      finish(job, { state, text: patch.text ?? "" });
      slots.release(job);
      return;
    }
    if (job && state === "needs_input") slots.question(job);
    update(id, patch);
  });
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
      update(row.id, { state: "running", runId });
      slots.joined(job);
      void (end ? Promise.resolve(end) : core.wait(runId)).then((ended) => {
        finish(job, ended);
        slots.release(job);
      });
    }
  };
  const keeper = keepHelpers(ctx, again, busy, join);
  const offDelegate = commands.define("desk.eris.delegate", {
    title: () => tr("helpers.delegate"),
    owner: "desk",
    agent: {
      description:
        "Coordinate long or multi-part work in the background. Split independent tasks among installed local workers and active registered endue AI agents. Returns a receipt immediately; acknowledge it and keep talking. The desk delivers each result. Read desk.eris.helpers for follow-up or to synthesize results. To add the person's words to a task, use desk.eris.add-to-task; to move a task to the other program, desk.eris.hand-over. When the work continues earlier Claude Code or Codex work, find its session with desk.agents.find-session and give it as session, so the program goes on with what it knows; a finished task's sessionId can be continued the same way. Choose each agent in this order: the one whose session holds the work, else the one better suited to it, else the one with more of its limit left (desk.agents.limits); say which reason in why.",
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
  const admitted = (tasks: Assignment[], links: Link[] = []) =>
    keeper.loaded() ? admit(tasks, links) : keeper.ready.then(() => admit(tasks, links));
  admitters.set(store, admitted);
  // A checked batch takes the next free number (kept rows count) and joins the queue.
  function admit(tasks: Assignment[], links: Link[] = []) {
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
    for (const [index, row] of rows.entries()) {
      const link = links[index] ?? {};
      const own = (row.after ?? []).flatMap((number) => jobs[number - 1] ?? []);
      const job: Job = { row, ...link, needs: [...own, ...(link.needs ?? [])] };
      for (const need of own) need.handsOn = true;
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
        "Read Eris's own delegated tasks with their source, state and answers, newest batch first. The plain listing gives counts and short previews; use batch to read a hand-off's answers, id to read one complete stored reply, or more:true to read older tasks. Use show:true when the person asks to see the workers.",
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
      return listHelpers(helperRows(store.get()), {
        ...(typeof batch === "string" ? { batch } : {}),
        ...(typeof id === "string" ? { id } : {}),
      });
    },
  });
  const offControl = defineControl(ctx, {
    live: (id) => live.get(id),
    waiting: slots.waiting,
    unqueue(job) {
      if (!slots.waiting(job)) return false;
      const waiting = queue.indexOf(job);
      if (waiting < 0) return false;
      queue.splice(waiting, 1);
      job.end = { state: "stopped", text: "" };
      live.delete(job.row.id);
      update(job.row.id, job.end);
      pump();
      return true;
    },
    async halt(job) {
      job.stopping = true;
      job.release?.();
      if (job.runId) await core?.stop(job.runId);
      else if (job.invocation) await stopLocal(job.invocation);
    },
    admit: admitted,
    update,
  });
  return () => {
    open = false;
    slots.off();
    updaters.delete(store);
    admitters.delete(store);
    live.clear();
    offDelegate();
    offShow();
    keeper.off();
    offControl();
    batons.off();
    core?.off();
  };
}
