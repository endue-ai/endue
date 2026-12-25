/** Eris's local tasks that run in the core (ADR 0580): a read-only task for Claude Code or Codex,
 * on a desk whose core found that program, is handed over with `desk.agents.ask`, invoked as Eris
 * as any worker is (her allowlist and the `perm` log apply), in the Local agents app's work folder
 * (`folder` inside it), instead of the app's own spawn, so its program outlives the desk. A task
 * that continues a session (ADR 0761) runs in that session's folder, through `desk.agents.work`
 * when it changes files, and hears the session its run works in. The run's
 * id, told by its `started` step, is kept beside the task in the runtime's store while it runs. At a
 * start, a task the core marked `interrupted` whose run is still listed is joined, never started
 * again: a joined run says nothing on agents.run, so its end is read from agents.runs every two
 * seconds. A task whose run is gone stays `interrupted`, with Run again. */
import type { LocalAgentRun } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { askArgs } from "../system/local-agent-schemas";
import { translationAsk } from "../system/local-translation";
import type { End, Helper } from "./delegation-tasks";

/** Where the runtime keeps each running task's run id, by the task's id. */
export const RUNS_KEY = "desk.eris.delegation-runs";
/** How often a run is read from agents.runs while it goes on. */
export const POLL_MS = 2_000;
/** The Local agents app's work folder setting (apps/local-agents/ui/settings.js). */
const FOLDER = "endue.local-agents.folder";
const IN_CORE = new Set(["claude", "codex"]);
/** Eris's tool that hands an agent read-only work (system/local-agent-commands.ts). */
const DESK_ASK = "desk.agents.ask";
/** Her tool that hands one work that may change files, continuing a session; the person approves. */
const DESK_WORK = "desk.agents.work";
const ERIS = "agent:eris";
/** As much of a prompt as the core keeps of it in a run (local_agents `clip`). */
const PROMPT_KEPT = 500;

/** How a run of agents.ask ended, as its task's end; undefined while it runs. */
export function endOf(run: LocalAgentRun): End | undefined {
  if (run.state === "running") return undefined;
  const session = run.sessionId ? { sessionId: run.sessionId } : {};
  if (run.state === "done") return { state: "done", text: run.text.slice(0, 8000), ...session };
  if (run.state === "stopped") return { state: "stopped", text: "", ...session };
  return { state: "failed", text: (run.error || run.text).slice(0, 8000), ...session };
}

/** What `row` asks the core: in the session it continues, else in the work folder `cwd`. */
export function askOf(row: Helper, prompt: string, cwd: string) {
  const where = row.session
    ? { sessionId: row.session, ...(row.fork ? { fork: true } : {}) }
    : cwd
      ? { folder: cwd }
      : {};
  return { agent: row.agent, prompt, ...where };
}

/** `folder` inside the work folder `base`, as the app's `inside` reads it; base when absent. */
export function workFolder(base: string, folder: string | undefined): string {
  if (folder === undefined) return base;
  const parts = folder.split(/[\\/]+/).filter((part) => part !== "" && part !== ".");
  if (/^([\\/~]|[A-Za-z]:)/.test(folder) || parts.includes(".."))
    throw new Error(`${folder} is not inside the work folder: give a folder relative to it.`);
  if (parts.length === 0) return base;
  return [(base || "~").replace(/[\\/]+$/, ""), ...parts].join("/");
}

/** A kept task whose run is still listed, and how it ended if it already did. */
export interface Joined {
  row: Helper;
  runId: string;
  end?: End;
}

export interface CoreRuns {
  /** Whether `row`'s work runs in the core. */
  takes(row: Helper): boolean;
  /** Hand over `row`'s work; `started` hears the run's id, `said` the session it works in once
   * the run says it; resolves with how it ended. */
  ask(
    row: Helper,
    prompt: string,
    started: (runId: string) => void,
    said?: (sessionId: string) => void,
  ): Promise<End>;
  /** The `interrupted` tasks among `rows` whose run is still listed; the others' runs are dropped. */
  join(rows: readonly Helper[]): Promise<Joined[]>;
  /** How run `runId` ends; `interrupted` when it is no longer listed. */
  wait(runId: string): Promise<End>;
  stop(runId: string): Promise<void>;
  /** Drop the run kept for task `id`. */
  forget(id: string): void;
  off(): void;
}

/** The core's runs for delegated tasks; undefined on a host without the core's local agents. */
export function coreRuns(ctx: ShellCtx): CoreRuns | undefined {
  const local = ctx.bridge?.localAgents;
  if (!local) return undefined;
  const storage = ctx.bridge.storage;
  let links: Record<string, string> = {};
  const loaded = storage
    .get<Record<string, unknown>>(RUNS_KEY)
    .then((saved) => {
      for (const [id, run] of Object.entries(saved ?? {}))
        if (typeof run === "string" && !(id in links)) links[id] = run;
    })
    .catch(() => undefined);
  const save = () => void storage.set(RUNS_KEY, { ...links }).catch(() => undefined);
  const forget = (id: string) => {
    if (!(id in links)) return;
    const { [id]: _gone, ...rest } = links;
    links = rest;
    save();
  };
  const waiters = new Map<string, ((end: End) => void)[]>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = (runId: string, end: End) => {
    const waiting = waiters.get(runId) ?? [];
    waiters.delete(runId);
    for (const done of waiting) done(end);
  };
  /** Read the runs once and settle each waiter whose run ended or is gone. */
  const look = async () => {
    const runs = await local.runs().catch(() => undefined);
    for (const runId of runs ? [...waiters.keys()] : []) {
      const run = runs?.find((r) => r.runId === runId);
      const end = run ? endOf(run) : { state: "interrupted" as const, text: "" };
      if (end) settle(runId, end);
    }
  };
  const poll = async () => {
    await look();
    timer = undefined;
    schedule();
  };
  const schedule = () => {
    if (timer === undefined && waiters.size) timer = setTimeout(() => void poll(), POLL_MS);
  };
  /** Handovers whose run has not said its id yet, by agent and the prompt as the core keeps it. */
  const starting = new Set<{ agent: string; prompt: string; claim: (runId: string) => void }>();
  const claimed = new Set<string>();
  /** Who hears the session a claimed run works in, by its id; each hears it once. */
  const sessions = new Map<string, (sessionId: string) => void>();
  const offEvents = local.onEvent((event) => {
    if (event.kind !== "run") return;
    const told = event.data.sessionId ?? event.data.run?.sessionId;
    const hear = sessions.get(event.data.runId);
    if (told && hear) {
      sessions.delete(event.data.runId);
      hear(told);
    }
    const run = event.data.run;
    if (!run) return;
    if (event.data.kind === "started" && !claimed.has(run.runId))
      for (const handover of starting)
        if (handover.agent === run.agent && handover.prompt === run.prompt) {
          starting.delete(handover);
          handover.claim(run.runId);
          break;
        }
    const end = waiters.has(run.runId) ? endOf(run) : undefined;
    if (end) settle(run.runId, end);
  });
  const wait = (runId: string) =>
    new Promise<End>((done) => {
      waiters.set(runId, [...(waiters.get(runId) ?? []), done]);
      // A run that ended before anyone waited for it is read at once.
      void look();
      schedule();
    });
  /** The folder `row` works in, or undefined when the core cannot take it there. */
  const cwdOf = (row: Helper): string | undefined => {
    const base = ctx.runtime.settings.get<unknown>(FOLDER, "");
    try {
      const cwd = workFolder(typeof base === "string" ? base : "", row.folder);
      return cwd === "" || /^[~/]/.test(cwd) ? cwd : undefined;
    } catch {
      return undefined;
    }
  };
  /** Start `row`'s work as Eris; the run's id once its `started` step or the answer says it.
   * Work that changes files goes to desk.agents.work, which waits for the person first. */
  const handOver = (row: Helper, prompt: string, cwd: string) =>
    new Promise<string>((resolve, reject) => {
      const ask = askOf(row, prompt, cwd);
      // Match the core's prompt before the long-running command returns, including a
      // translation's instruction. Otherwise that worker cannot be stopped mid-turn.
      const sent = row.changeFiles ? prompt.trim() : translationAsk(askArgs(ask)).prompt;
      const kept = [...sent].slice(0, PROMPT_KEPT).join("");
      const handover = { agent: row.agent, prompt: kept, claim: resolve };
      starting.add(handover);
      ctx.runtime.commands
        .run(row.changeFiles ? DESK_WORK : DESK_ASK, ask, ERIS)
        .then((answer) => {
          const runId = (answer as { runId?: unknown } | undefined)?.runId;
          if (typeof runId === "string") resolve(runId);
          else reject(new Error("the run went missing"));
        }, reject)
        .finally(() => starting.delete(handover));
    });
  return {
    // A task that continues a session runs in the session's folder; one that changes files only
    // continues one (the Local agents app's work runs the others).
    takes: (row) =>
      row.source === "local" &&
      IN_CORE.has(row.agent) &&
      (row.session !== undefined || (!row.changeFiles && cwdOf(row) !== undefined)) &&
      ctx.store.get().localAgents.some((agent) => agent.id === row.agent && agent.program),
    async ask(row, prompt, started, said) {
      const runId = await handOver(row, prompt, row.session ? "" : (cwdOf(row) ?? ""));
      claimed.add(runId);
      if (said) sessions.set(runId, said);
      await loaded;
      links = { ...links, [row.id]: runId };
      save();
      started(runId);
      const end = await wait(runId);
      claimed.delete(runId);
      sessions.delete(runId);
      forget(row.id);
      return end;
    },
    async join(rows) {
      await loaded;
      const kept = rows.filter((row) => row.state === "interrupted" && links[row.id]);
      if (!kept.length) return [];
      const runs = await local.runs().catch(() => undefined);
      if (!runs) return [];
      return kept.flatMap((row): Joined[] => {
        const runId = links[row.id] as string;
        const run = runs.find((r) => r.runId === runId);
        if (!run) {
          forget(row.id);
          return [];
        }
        const end = endOf(run);
        return [{ row, runId, ...(end ? { end } : {}) }];
      });
    },
    wait,
    stop: (runId) =>
      local.stop(runId).then(
        () => undefined,
        () => undefined,
      ),
    forget,
    off: () => {
      offEvents();
      clearTimeout(timer);
      waiters.clear();
    },
  };
}
