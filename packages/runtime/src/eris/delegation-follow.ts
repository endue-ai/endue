/**
 * More work for a task Eris handed out, in words (CX-05, ADR 0764): "Claude, fix the settings
 * wording too" goes to the same agent, in the same session once its run ends; "move that to Codex"
 * stops the task and hands the rest to the other program with a baton (ADR 0762), in that
 * program's session for the same folder when it has one (`desk.agents.find-session`).
 */
import type { LocalAgentsBridge } from "../bridge/types";
import { findSessions } from "../system/local-agent-find";
import { isLocalAgent } from "../system/local-ids";
import type { Assignment, Helper, Job } from "./delegation-tasks";

/** The session a task worked in, which a follow-up continues: a fork's own copy, else its session. */
export const workedIn = (row: Helper, end?: Job["end"]) =>
  end?.sessionId ?? row.sessionId ?? (row.fork ? undefined : row.session);

/** `row` as it starts after `from` ended: in the session `from` worked in, if it knows one. */
export function continuing(
  row: Helper,
  from: Job,
  update: (id: string, patch: Partial<Helper>) => void,
): Helper {
  const session = row.source === "local" ? workedIn(from.row, from.end) : undefined;
  if (!session || row.session === session) return row;
  const { fork: _copy, folder: _folder, ...rest } = row;
  update(row.id, { session });
  return { ...rest, session };
}

/** A follow-up of `row`: the person's words as its task, for the same agent and access. */
export function followUp(row: Helper, text: string): Assignment {
  const session = row.source === "local" && !busyRow(row) ? workedIn(row) : undefined;
  return {
    source: row.source,
    agent: row.agent,
    task: text,
    ...(row.changeFiles ? { changeFiles: true } : {}),
    ...(session ? { session } : row.folder ? { folder: row.folder } : {}),
    follows: { task: row.id, how: "add" },
  };
}

const busyRow = (row: Helper) => row.state === "queued" || row.state === "running";

/** Where `row`'s work is: the folder of the session it worked in, else none known. */
export async function folderOf(
  row: Helper,
  local?: LocalAgentsBridge,
): Promise<string | undefined> {
  const session = workedIn(row);
  if (!session || !local || !isLocalAgent(row.agent)) return undefined;
  const read = await local.transcript(row.agent, session, 1).catch(() => undefined);
  return read?.session.projectRoot ?? read?.session.cwd ?? undefined;
}

/** `to`'s session that best holds `row`'s work in `folder`, unless a run works in it now. */
export async function sessionFor(
  local: LocalAgentsBridge | undefined,
  to: "claude" | "codex",
  row: Helper,
  folder: string | undefined,
  now: number,
  running: ReadonlySet<string>,
): Promise<string | undefined> {
  if (!local || !folder) return undefined;
  const ask = { words: row.task, agent: to, folder, limit: 3 };
  const found = await findSessions(local, ask, now, running)
    .then((all) => all[to] ?? [])
    .catch(() => []);
  return found.find((s) => !s.running && s.why.includes("same project"))?.sessionId;
}

/** The task that takes `row`'s work over: the same task, the person's words, and a baton. */
export function handOver(
  row: Helper,
  to: "claude" | "codex",
  session: string | undefined,
  text?: string,
  why?: string,
): Assignment {
  return {
    source: "local",
    agent: to,
    task: row.task,
    ...(row.changeFiles ? { changeFiles: true } : {}),
    ...(session ? { session } : row.folder && row.source === "local" ? { folder: row.folder } : {}),
    ...(why ? { why } : {}),
    ...(text ? { added: [text] } : {}),
    follows: { task: row.id, how: "hand" },
  };
}
