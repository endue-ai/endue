/** What Eris delegates (ADR 0445): a task's shape and its checks as desk.eris.delegate takes it, the
 * schema her tool offers, and how a worker's answer reads as the task's end. */
import { CommandError } from "../commands";

export const MAX_BATCH = 16;
/** How long her reason for an agent may be. */
export const WHY_MAX = 140;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
/** A session id as agents.ask takes it (local-agent-schemas.ts `SESSION`). */
const SESSION = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
/** The programs whose sessions a task continues: the core runs them (delegation-local.ts). */
const IN_CORE = new Set(["claude", "codex"]);

export type HelperState =
  | "queued"
  | "running"
  | "done"
  | "failed"
  | "stopped"
  | "needs_input"
  | "interrupted";

/** What a task that has not started waits for: an earlier task or a free place (its turn), the
 * person's yes on its baton, or their approval to change files. Never kept. */
export type Waiting = "turn" | "baton" | "approval";

export interface Assignment {
  source: "local" | "endue";
  agent: string;
  task: string;
  changeFiles?: boolean;
  folder?: string;
  after?: number[];
  /** The program's session it continues (CX-02), in that session's own folder. */
  session?: string;
  /** Codex only, with session: it continues a copy, leaving the session as it was. */
  fork?: boolean;
  /** Why Eris chose this agent (ADR 0763). */
  why?: string;
  /** Lines the person added to its baton before it started. */
  added?: string[];
  /** The task it follows (ADR 0764): one more line for it, or work handed over from it. */
  follows?: { task: string; how: "add" | "hand" };
}

export interface Helper extends Assignment {
  id: string;
  batch: string;
  name: string;
  state: HelperState;
  text: string;
  conversationUrl?: string;
  /** The session its run works in, once the run says it: a later task can continue it. */
  sessionId?: string;
  /** What the earlier tasks handed it, as its agent reads it (ADR 0762). */
  baton?: string;
  /** The continued session's title and when it was last active, read as the task started. */
  sessionTitle?: string;
  sessionAt?: string;
  /** What it waits for while it is queued (JN-04); the store holds it, the keeper never does. */
  waiting?: Waiting;
  /** The core's run it went to, once started (JN-02): its steps say what it does. Not kept. */
  runId?: string;
  /** When it ended, on the desk's clock: its island stays a minute after (ADR 0800). Not kept. */
  endedAt?: number;
}

const over = (state: HelperState) =>
  state === "done" || state === "failed" || state === "stopped" || state === "interrupted";

/**
 * `row` with `patch`: a wait goes once the row no longer waits to start. A row that ends then
 * keeps `at` as when it ended, one that ended keeps its time, and one that goes on again drops it.
 */
export function patched(row: Helper, patch: Partial<Helper>, at?: number): Helper {
  const { waiting, endedAt, ...next } = { ...row, ...patch };
  const ended = !over(next.state) ? undefined : over(row.state) ? endedAt : (patch.endedAt ?? at);
  return {
    ...next,
    ...(waiting && next.state === "queued" ? { waiting } : {}),
    ...(ended === undefined ? {} : { endedAt: ended }),
  };
}

/** How a task ended. */
export type End = Pick<Helper, "state" | "text" | "conversationUrl" | "sessionId">;

/** A task in the scheduler (`delegation.ts`): its row, what it waits for, how it runs and ended. */
export interface Job {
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
  /** How its prerequisites may end for it to run: done (the default), any way but stopped (a
   * follow-up), or any way (work handed over, ADR 0764). */
  takes?: "unstopped" | "any";
  /** A follow-up: it continues the session this task worked in, once that task ends. */
  continues?: Job;
}

/** Whether a prerequisite that ended `state` lets a task that `takes` run. */
export const passes = (takes: Job["takes"], state: HelperState | undefined) =>
  takes === "any"
    ? state !== undefined
    : takes === "unstopped"
      ? !!state && state !== "stopped"
      : state === "done";

export const fields = (arg: unknown) => (arg ?? {}) as Record<string, unknown>;
export const bad = (text: string) => new CommandError("failed", text);

export function assignments(input: unknown): Assignment[] {
  const tasks = fields(input).tasks;
  if (!Array.isArray(tasks) || !tasks.length || tasks.length > MAX_BATCH)
    throw bad("Give one to sixteen tasks.");
  return tasks.map((raw, index) => {
    const { source, agent, task, changeFiles, folder, after, session, fork, why } = fields(raw);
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
    if (
      session !== undefined &&
      (source !== "local" ||
        !IN_CORE.has(agent) ||
        typeof session !== "string" ||
        !SESSION.test(session) ||
        folder !== undefined)
    )
      throw bad(
        "Only a local claude or codex task continues a session: give its exact id, and no folder.",
      );
    if (fork !== undefined && (fork !== true || agent !== "codex" || session === undefined))
      throw bad("fork: true continues a copy of a codex session, with session.");
    if (why !== undefined && (typeof why !== "string" || !why.trim() || [...why].length > WHY_MAX))
      throw bad(`Say why this agent in 1 to ${WHY_MAX} characters.`);
    return {
      ...(Array.isArray(after) ? { after: after as number[] } : {}),
      source,
      agent,
      task: task.trim(),
      ...(changeFiles === true ? { changeFiles } : {}),
      ...(typeof folder === "string" ? { folder } : {}),
      ...(typeof session === "string" ? { session } : {}),
      ...(fork === true ? { fork } : {}),
      ...(typeof why === "string" ? { why: why.trim() } : {}),
    };
  });
}

/** The session a task's row writes to now, if any: a fork writes only to its own copy. */
const writes = (row: Helper) => (row.fork ? row.sessionId : (row.sessionId ?? row.session));

/**
 * Why one of `tasks` may not start: it continues a session that a task in `working`, a run in
 * `running` or an earlier task of the batch it does not wait for (after) works in. One writer per
 * session; a fork copies the session, so it never clashes.
 */
export function sessionInUse(
  tasks: readonly Assignment[],
  working: readonly Helper[],
  running: readonly { runId: string; agent: string; sessionId?: string }[],
  stop: string,
): string | undefined {
  for (const [index, task] of tasks.entries()) {
    const id = task.session;
    if (!id || task.fork) continue;
    const row = working.find((r) => writes(r) === id);
    if (row)
      return `Task ${row.id} (${row.name}) works in session ${id} now. Wait for its answer, or stop it with ${stop} first.`;
    const run = running.find((r) => r.sessionId === id);
    if (run) return `A run of ${run.agent} (${run.runId}) works in session ${id} now. Wait for it.`;
    const earlier = tasks.findIndex((t, i) => i < index && t.session === id && !t.fork);
    if (earlier >= 0 && !task.after?.includes(earlier + 1))
      return `Tasks ${earlier + 1} and ${index + 1} both continue session ${id}: make task ${index + 1} wait for task ${earlier + 1} (after).`;
  }
  return undefined;
}

export const taskSpec = {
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
    session: {
      type: "string",
      maxLength: 128,
      description:
        "Local claude or codex only. A session of that program to continue (desk.agents.find-session), so it works with what it already knows, in that session's own folder. With changeFiles, the person approves it first. One task at a time per session.",
    },
    fork: {
      type: "boolean",
      description: "Codex only, with session: continue a copy and leave the session as it was.",
    },
    why: {
      type: "string",
      minLength: 1,
      maxLength: WHY_MAX,
      description:
        "Why this agent, in a short sentence the person reads in the task panel: the session that holds the work, what suits it, or the limit it has left.",
    },
  },
  required: ["source", "agent", "task"],
  additionalProperties: false,
};

const ENDED = new Set<unknown>(["done", "needs_input", "interrupted", "stopped"]);

/** A worker command's answer as the task's end. */
export function outcome(source: Assignment["source"], raw: unknown): End {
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
