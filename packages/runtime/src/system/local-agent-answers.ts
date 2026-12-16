/**
 * How the desk.agents.* tools answer (ADR 0110): a run, a session and a message cut short, so a
 * turn stays small, and an ask that waits for its run's end.
 */
import type { LocalAgentMessage, LocalAgentRun, LocalAgentSession } from "@endue-ai/bridge";
import type { LocalAgentsBridge, LocalAsk } from "../bridge/types";
import { CommandError } from "../commands";
import { applyRunStep } from "./local-agents";

/** How much of a text a tool's answer carries, so a turn stays small. */
const TOOL_TEXT = 2000;
export const ENDED = new Set(["done", "failed", "stopped"]);

export const cut = (text: string) =>
  text.length > TOOL_TEXT ? `${text.slice(0, TOOL_TEXT)}…` : text;

/** A run as a command answers it: short, with what Eris needs to go on, and its program's process
 * id while it runs, so an app can tell which processes are the run's (ADR 0412). */
export function runAnswer(run: LocalAgentRun) {
  return {
    runId: run.runId,
    agent: run.agent,
    state: run.state,
    text: cut(run.text),
    tools: run.tools,
    ...(run.sessionId ? { sessionId: run.sessionId } : {}),
    ...(run.state === "running" && run.pid ? { pid: run.pid } : {}),
    ...(run.error ? { error: run.error } : {}),
    ...(run.limit ? { limit: run.limit } : {}),
  };
}

/**
 * One line of a run's answer for the person to see beside Eris's work (ADR 0769): the first line
 * of the agent's reply, once it is done; none while it runs or when it failed.
 */
export function replyGist(result: unknown): string | undefined {
  const { state, text } = (result ?? {}) as { state?: unknown; text?: unknown };
  if (state !== "done" || typeof text !== "string") return undefined;
  const line = text
    .split("\n")
    .map((l) =>
      l
        .replace(/^[#>*\-\s]+/, "")
        .replace(/\*\*/g, "")
        .trim(),
    )
    .find(Boolean);
  return line || undefined;
}

/** A run as desk.agents.runs lists it: also its access, folder and prompt, so an app can tell whose it is. */
export const listedAnswer = (run: LocalAgentRun) => ({
  ...runAnswer(run),
  ...{ access: run.access, cwd: run.cwd, prompt: run.prompt },
});

export const sessionAnswer = (s: LocalAgentSession) => ({
  id: s.id,
  title: s.title,
  updatedAt: s.updatedAt,
  archived: s.archived,
  imported: s.imported,
  ...(s.cwd ? { cwd: s.cwd } : {}),
  ...(s.branch ? { branch: s.branch } : {}),
});

export const messageAnswer = (m: LocalAgentMessage) => ({
  role: m.role,
  text: cut(m.text),
  ...(m.name ? { name: m.name } : {}),
});

/**
 * Ask, then wait for the run's end (or `waitMs`, after which it answers the run as it stands, still
 * running). Steps that arrive before the run's id is known wait for it.
 */
export function askAndWait(
  local: LocalAgentsBridge,
  ask: LocalAsk,
  waitMs: number,
): Promise<LocalAgentRun> {
  return new Promise((resolve, reject) => {
    let runs: LocalAgentRun[] = [];
    let id: string | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const early: Parameters<typeof applyRunStep>[1][] = [];
    const finish = () => {
      clearTimeout(timer);
      off();
      const run = runs[0];
      if (run) resolve(run);
      else reject(new CommandError("failed", "the run went missing"));
    };
    const step = (data: Parameters<typeof applyRunStep>[1]) => {
      if (data.runId !== id) return;
      runs = applyRunStep(runs, data);
      if (ENDED.has(data.kind)) finish();
    };
    const off = local.onEvent((event) => {
      if (event.kind !== "run") return;
      if (id === undefined) early.push(event.data);
      else step(event.data);
    });
    local.ask(ask).then(
      (run) => {
        id = run.runId;
        runs = [run];
        for (const data of early.splice(0)) step(data);
        if (runs[0]?.state === "running") timer = setTimeout(finish, waitMs);
        else finish();
      },
      (error: unknown) => {
        off();
        reject(error);
      },
    );
  });
}
