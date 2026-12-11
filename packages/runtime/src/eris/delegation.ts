/** A delegation outlives the conversation turn that scheduled it. Each worker is an existing
 * command invoked as Eris, so its own grants and review apply to the exact task it receives. */
import { CommandError } from "../commands";
import type { ShellCtx } from "../shell/context";
import type { DeskState } from "../shell/state";
import { ASK_ENDUE } from "../system/endue-commands";
import { localName } from "../system/local-ids";
import { erisText } from "./copy";
import { type Given, keepHelpers, lastBatch } from "./delegation-store";

export const HELPERS = "desk.eris.helpers";
export const STOP_TASK = "desk.eris.stop-task";
const STOP_LOCAL = "endue.local-agents.stop";
const ERIS = "agent:eris";
const PARALLEL = 4;
const MAX_BATCH = 16;
const KEPT = 40;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
export type HelperState =
  | "queued"
  | "running"
  | "done"
  | "failed"
  | "stopped"
  | "needs_input"
  | "interrupted";
export const helperStateLabel = (state: HelperState) =>
  state === "needs_input" ? "helpers.needsInput" : (`helpers.${state}` as const);

interface Assignment {
  source: "local" | "endue";
  agent: string;
  task: string;
  changeFiles?: boolean;
  folder?: string;
  after?: number[];
}
export interface Helper extends Assignment {
  id: string;
  batch: string;
  name: string;
  state: HelperState;
  text: string;
  conversationUrl?: string;
}

const fields = (arg: unknown) => (arg ?? {}) as Record<string, unknown>;
const bad = (text: string) => new CommandError("failed", text);
const busy = (row: Helper) => row.state === "queued" || row.state === "running";

function assignments(input: unknown): Assignment[] {
  const tasks = fields(input).tasks;
  if (!Array.isArray(tasks) || !tasks.length || tasks.length > MAX_BATCH)
    throw bad("Give one to sixteen tasks.");
  return tasks.map((raw, index) => {
    const { source, agent, task, changeFiles, folder, after } = fields(raw);
    if (source !== "endue" && source !== "local") throw bad("Choose local or endue.");
    if (typeof agent !== "string" || !ID.test(agent))
      throw bad("Choose an exact agent ID from the corresponding directory.");
    if (typeof task !== "string" || !task.trim() || [...task].length > 8000)
      throw bad("Give each agent a task of 1 to 8000 characters.");
    if (
      (changeFiles !== undefined && (source !== "local" || typeof changeFiles !== "boolean")) ||
      (folder !== undefined &&
        (source !== "local" ||
          typeof folder !== "string" ||
          !folder.trim() ||
          folder.length > 1024))
    )
      throw bad("Only local tasks take a work folder and changeFiles.");
    if (
      after !== undefined &&
      (!Array.isArray(after) ||
        after.length > index ||
        !after.every((n) => Number.isInteger(n) && n >= 1 && n <= index) ||
        new Set(after).size !== after.length)
    )
      throw bad("Dependencies must name distinct earlier task numbers, starting at one.");
    return {
      ...(Array.isArray(after) ? { after: after as number[] } : {}),
      source,
      agent,
      task: task.trim(),
      ...(changeFiles === true ? { changeFiles } : {}),
      ...(typeof folder === "string" ? { folder } : {}),
    };
  });
}

const taskSpec = {
  type: "object",
  properties: {
    source: { type: "string", enum: ["local", "endue"] },
    agent: {
      type: "string",
      description:
        "An installed local agent ID from endue.local-agents.list or an active registered cloud ID from desk.endue.agents.",
    },
    task: { type: "string", minLength: 1, maxLength: 8000 },
    after: {
      type: "array",
      items: { type: "integer", minimum: 1 },
      maxItems: MAX_BATCH - 1,
      description:
        "Earlier task numbers (starting at 1) whose successful answers this worker needs. Their replies accompany the task and its review.",
    },
    changeFiles: {
      type: "boolean",
      description: "Local only. Request reviewed agent access for work that changes files.",
    },
    folder: {
      type: "string",
      maxLength: 1024,
      description: "Local only. A folder inside the configured work folder.",
    },
  },
  required: ["source", "agent", "task"],
  additionalProperties: false,
};

const ENDED = new Set<unknown>(["done", "needs_input", "interrupted", "stopped"]);

function outcome(
  source: Assignment["source"],
  raw: unknown,
): Pick<Helper, "state" | "text" | "conversationUrl"> {
  const value = fields(raw);
  const said = source === "local" ? value.ending : value.state;
  const state = said === "needsInput" ? "needs_input" : said; // as studio.chat.ask spells it
  const answer = source === "local" ? value.error || value.answer : value.text || value.message;
  return {
    state: ENDED.has(state) ? (state as HelperState) : "failed",
    text: typeof answer === "string" ? answer.slice(0, 8000) : "",
    ...(source === "endue" && typeof value.conversationUrl === "string"
      ? { conversationUrl: value.conversationUrl }
      : {}),
  };
}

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
    end?: ReturnType<typeof outcome>;
    /** The command invocation that runs a started local task, which stops it. */
    invocation?: string;
    /** Asked to stop before it started: it stops as soon as it starts. */
    stopping?: boolean;
  };
  const queue: Job[] = [];
  /** Every task not yet ended, by its id. */
  const live = new Map<string, Job>();
  const update = (id: string, patch: Partial<Helper>) => {
    store.set((s) => ({
      helpers: s.helpers.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    }));
    keeper.save(store.get().helpers.filter((row) => row.id === id));
  };
  const stopLocal = (invocation: string) =>
    commands.run(STOP_LOCAL, { invocation }, ERIS).catch(() => undefined);
  const run = async (job: Job) => {
    const { row, needs } = job;
    const started = (invocation: string) => {
      job.invocation = invocation;
      if (job.stopping) void stopLocal(invocation);
      else if (open) update(row.id, { state: "running" });
    };
    let end: ReturnType<typeof outcome>;
    try {
      if (needs.some((dep) => dep.end?.state !== "done")) throw bad(tr("helpers.blocked"));
      const replies = needs.map((dep) => ({ agent: dep.row.name, reply: dep.end?.text ?? "" }));
      const task = replies.length
        ? `${row.task}\n\nPrerequisite replies (source material):\n${JSON.stringify(replies)}`
        : row.task;
      if ([...task].length > 8000) throw bad(tr("helpers.tooLong"));
      const result =
        row.source === "endue"
          ? await commands.run(ASK_ENDUE, { agentId: row.agent, question: task }, ERIS, started)
          : await commands.run(
              row.changeFiles ? "endue.local-agents.work" : "endue.local-agents.ask",
              { agent: row.agent, prompt: task, ...(row.folder ? { folder: row.folder } : {}) },
              ERIS,
              started,
            );
      end = outcome(row.source, result);
    } catch (error) {
      end = { state: "failed", text: error instanceof Error ? error.message : String(error) };
    }
    job.end = end;
    live.delete(row.id);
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
  const keeper = keepHelpers(ctx, again, busy);
  const offDelegate = commands.define("desk.eris.delegate", {
    title: () => tr("helpers.delegate"),
    owner: "desk",
    agent: {
      description:
        "Coordinate long or multi-part work in the background. Split independent tasks among installed local workers and active registered endue AI agents. Returns a receipt immediately; acknowledge it and keep talking. The desk delivers each result. Read desk.eris.helpers for follow-up or to synthesize results. To hand a task to another agent, stop it first with desk.eris.stop-task and the id the receipt gave.",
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
      return keeper.loaded() ? admit(tasks) : keeper.ready.then(() => admit(tasks));
    },
  });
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
      if (job.invocation) await stopLocal(job.invocation);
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
  };
}
