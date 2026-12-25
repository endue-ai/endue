/**
 * The replay of one of her tasks (ADR 0831): a task whose calls went to another app's window kept
 * pictures of them under its turn, and its row offers Replay, which opens `endue.replay` on it.
 * Replay shows only while the replays' app is installed; while it is missing and official, the row
 * offers its install by name instead, and a press installs it (ADR 0911). A failed open says why.
 * Pure but for the presses: `task-row.ts` draws the button.
 */
import type { AppInfo, Language } from "@endue-ai/bridge";
import type { ErisTask } from "../eris/tasks";
import { type GestureDesk, runGesture } from "../gesture";
import type { OfficialApp } from "../official/catalog";
import { INSTALL_OFFICIAL, neededOf } from "../official/needed";

/** The app that keeps and shows the replays. */
export const REPLAY_APP = "endue.replay";
/** The command that shows the replays' window on one. */
export const REPLAY_OPEN = "endue.replay.open";

/** Whether `t` has a replay to watch: it is named by its turn and went to another app. */
export const replayable = (t: Pick<ErisTask, "turnId" | "steps">): boolean =>
  Boolean(t.turnId && t.steps?.some((row) => row.os));

/** What the row offers for a replay: open it, install the app that shows it, or nothing. */
export type ReplayControl = { kind: "open" } | { kind: "install"; name: string } | undefined;

export function replayControl(
  listed: readonly AppInfo[],
  language: Language,
  catalog?: readonly OfficialApp[],
): ReplayControl {
  const needed = neededOf(REPLAY_APP, listed, language, catalog);
  if (needed.installed) return { kind: "open" };
  return needed.official ? { kind: "install", name: needed.name } : undefined;
}

/** Open the replay of `t` for the person; false once its failure was said. */
export function openReplay(desk: GestureDesk, t: Pick<ErisTask, "turnId">): Promise<boolean> {
  if (!t.turnId) return Promise.resolve(false);
  return runGesture(desk, REPLAY_OPEN, { id: t.turnId });
}

/** Install the replays' app on the person's press; false once its failure was said. */
export const installReplay = (desk: GestureDesk): Promise<boolean> =>
  runGesture(desk, INSTALL_OFFICIAL, { app: REPLAY_APP });
