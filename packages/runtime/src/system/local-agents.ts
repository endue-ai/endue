/**
 * The agent programs on this computer in the shell (ADR 0110): the core finds Claude Code and Codex
 * by their own files (agents.list), the agent bar lists each one it found, and its screen opens as
 * the view `local:<id>`. Runs, the person's and Eris's, are kept from agents.runs and every
 * agents.run step, so a run started anywhere lights the agent's dot and shows on its screen; each
 * running run's last tool step is kept beside them, for what its agent does now (JN-02).
 */
import type { LocalAgentId, LocalAgentRun, LocalAgentRunData } from "@endue-ai/bridge";
import type { RunStep } from "../eris/agent-steps";
import type { Ctx } from "../shell/actions";
import { openView } from "../shell/windows";
import { codexActivity } from "./codex-activity";
import { LOCAL_VIEW } from "./local-ids";

export { badgeOf, isLocalAgent, LOCAL_VIEW, localName } from "./local-ids";

/** The longest answer a run keeps, as the core cuts it. */
const TEXT_MAX = 8000;
/** The runs the shell keeps, as the core does. */
const RUNS_MAX = 50;

export const isRunning = (run: LocalAgentRun) => run.state === "running";

/** Working while a run of it is going on. */
export function localPresence(id: string, runs: readonly LocalAgentRun[]): "working" | "idle" {
  return runs.some((r) => r.agent === id && isRunning(r)) ? "working" : "idle";
}

/** `text` cut to what a run keeps. */
const kept = (text: string) => (text.length > TEXT_MAX ? text.slice(0, TEXT_MAX) : text);

/**
 * The runs after one step: a step that carries its run (started, and every end) replaces it; a text
 * step adds a block to the answer and a tool step counts a tool. A step of a run the shell does not
 * know yet waits for the run it will bring.
 */
export function applyRunStep(
  runs: readonly LocalAgentRun[],
  data: LocalAgentRunData,
): LocalAgentRun[] {
  const at = runs.findIndex((r) => r.runId === data.runId);
  if (data.run) {
    const run = data.run;
    const rest = runs.filter((r) => r.runId !== run.runId);
    return at < 0 ? [run, ...rest].slice(0, RUNS_MAX) : runs.map((r, i) => (i === at ? run : r));
  }
  const known = runs[at];
  if (!known) return [...runs];
  const sessionId = data.sessionId ?? known.sessionId;
  let next: LocalAgentRun = { ...known, ...(sessionId ? { sessionId } : {}) };
  if (data.kind === "text" && data.text)
    next = { ...next, text: kept(next.text ? `${next.text}\n\n${data.text}` : data.text) };
  if (data.kind === "tool") next = { ...next, tools: next.tools + 1 };
  return runs.map((r, i) => (i === at ? next : r));
}

/** The runs' last tool steps after one step, or undefined when it changes none: a run's end drops its own. */
export function applyToolStep(
  steps: Readonly<Record<string, RunStep>>,
  data: LocalAgentRunData,
): Record<string, RunStep> | undefined {
  if (data.kind === "tool" && data.tool)
    return {
      ...steps,
      [data.runId]: { tool: data.tool, ...(data.detail ? { detail: data.detail } : {}) },
    };
  if (data.kind === "text" || data.kind === "started" || !(data.runId in steps)) return undefined;
  const { [data.runId]: _ended, ...rest } = steps;
  return rest;
}

/** Read the agents found and their runs; a host without local agents leaves both empty. */
export async function loadLocalAgents(ctx: Ctx): Promise<void> {
  const local = ctx.bridge.localAgents;
  if (!local) return;
  const [agents, runs] = await Promise.all([
    local.list().catch(() => undefined),
    local.runs().catch(() => undefined),
  ]);
  ctx.store.set((s) => ({
    ...(agents ? { localAgents: agents } : {}),
    ...(runs ? { localRuns: runs } : { localRuns: s.localRuns }),
  }));
}

/**
 * Keep the state current: each run step updates its run, and a run's end or an import reads the
 * agents again (their counts changed). Returns the unsubscribe.
 */
export function watchLocalAgents(ctx: Ctx): () => void {
  const local = ctx.bridge.localAgents;
  if (!local) return () => undefined;
  return local.onEvent((event) => {
    if (event.kind === "usage" || event.kind === "limits") return;
    if (event.kind === "changed") {
      void loadLocalAgents(ctx);
      return;
    }
    const data = event.data;
    ctx.store.set((s) => {
      const steps = applyToolStep(s.localSteps, data);
      return {
        localRuns: applyRunStep(s.localRuns, data),
        ...(steps ? { localSteps: steps } : {}),
      };
    });
    if (data.kind === "done" || data.kind === "failed" || data.kind === "stopped") {
      if (data.run?.agent === "codex") codexActivity(ctx).record(data.run);
      void local.list().then(
        (agents) => ctx.store.set({ localAgents: agents }),
        () => undefined,
      );
    }
  });
}

/** Open a local agent's screen in the middle of the desk; on one of its sessions, given `session`. */
export function selectLocalAgent(ctx: Ctx, id: LocalAgentId, session?: string): void {
  if (session) {
    const wish = wishOf(ctx, id);
    if (wish.hear) wish.hear(session);
    else wish.session = session;
  }
  ctx.store.set({ popover: null });
  openView(ctx, `${LOCAL_VIEW}${id}`);
}

/** The session asked of each agent's screen, and the screen that hears it (ADR 0763). */
interface Wish {
  session?: string;
  hear?: (session: string) => void;
}
const wishes = new WeakMap<object, Map<LocalAgentId, Wish>>();
function wishOf(ctx: Pick<Ctx, "store">, id: LocalAgentId): Wish {
  const all = wishes.get(ctx.store) ?? new Map<LocalAgentId, Wish>();
  wishes.set(ctx.store, all);
  const wish = all.get(id) ?? {};
  all.set(id, wish);
  return wish;
}

/** An agent's screen hears the sessions asked of it; one asked before it was drawn comes next. */
export function hearSessions(
  ctx: Pick<Ctx, "store">,
  id: LocalAgentId,
  hear: (session: string) => void,
): () => void {
  const wish = wishOf(ctx, id);
  wish.hear = hear;
  const waiting = wish.session;
  wish.session = undefined;
  if (waiting) queueMicrotask(() => wish.hear === hear && hear(waiting));
  return () => {
    if (wish.hear === hear) wish.hear = undefined;
  };
}
