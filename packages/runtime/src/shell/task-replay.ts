/**
 * The replay of one of her tasks (ADR 0831): a task whose calls went to another app's window kept
 * pictures of them under its turn, and its row offers Replay, which opens `endue.replay` on it.
 * Pure but for the press: `task-row.ts` draws the button.
 */
import type { ErisTask } from "../eris/tasks";

/** The command that shows the replays' window on one. */
export const REPLAY_OPEN = "endue.replay.open";

/** Whether `t` has a replay to watch: it is named by its turn and went to another app. */
export const replayable = (t: Pick<ErisTask, "turnId" | "steps">): boolean =>
  Boolean(t.turnId && t.steps?.some((row) => row.os));

/** Open the replay of `t` through the commands the desk runs. */
export function openReplay(
  commands: { run(id: string, args?: unknown): Promise<unknown> } | undefined,
  t: Pick<ErisTask, "turnId">,
): Promise<unknown> {
  if (!commands || !t.turnId) return Promise.resolve(undefined);
  return commands.run(REPLAY_OPEN, { id: t.turnId }).catch(() => undefined);
}
