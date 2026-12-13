/**
 * Eris's sub-agents at work, for her moons and the card beside her: who each one is, what it was
 * asked, since when, and which face it shows. Her own local runs count, and so does every helper
 * she delegated to (delegation.ts). A local helper's work is a local run of hers too, so it counts
 * once, under the helper's id (its moon keeps its orbit when the run starts), with the run's start.
 */
import type { LocalAgentRun } from "@endue-ai/bridge";
import type { DeskState } from "../shell/state";
import { facePicture } from "../system/endue-ids";
import { isLocalAgent, localName } from "../system/local-ids";
import type { Helper } from "./delegation";

/** The face a sub-agent shows: its program's mark, the endue agent's picture, or an initial. */
export type FaceKind = "claude" | "codex" | "picture" | "initial";

export interface SubAgent {
  /** Its moon's id: the run's for one of her local runs, the row's for a helper. */
  id: string;
  source: "local" | "endue";
  /** The program on this computer (`claude`) or the endue agent's id. */
  agent: string;
  name: string;
  task: string;
  state: "running" | "queued";
  /** When it started, in wall-clock ms, where the desk knows (a local run's start). */
  since?: number;
  face: FaceKind;
}

const startOf = (run: LocalAgentRun | undefined) => {
  const at = run ? Date.parse(run.startedAt) : Number.NaN;
  return Number.isNaN(at) ? {} : { since: at };
};

/** The run a running local helper started: the one asked its task, else one of its program. */
function runOf(row: Helper, runs: readonly LocalAgentRun[], claimed: Set<string>) {
  if (row.source !== "local" || row.state !== "running") return undefined;
  const free = runs.filter((run) => run.agent === row.agent && !claimed.has(run.runId));
  const run = free.find((r) => r.prompt === row.task || r.prompt.startsWith(`${row.task}\n`));
  return run ?? free[0];
}

/** The face kind of `agent` from `source`: its program's mark, its picture, or its initial. */
export function faceKindOf(s: DeskState, source: SubAgent["source"], agent: string): FaceKind {
  if (source === "local") return isLocalAgent(agent) ? agent : "initial";
  return facePicture(s.endue.pictures[agent]) ? "picture" : "initial";
}

/** Every sub-agent of hers that runs or waits its turn: her own local runs first, then helpers. */
export function subAgents(s: DeskState): SubAgent[] {
  const runs = s.localRuns.filter(
    (run) =>
      run.state === "running" && (run.caller === "agent:eris" || s.erisRuns.includes(run.runId)),
  );
  const claimed = new Set<string>();
  const helpers = s.helpers
    .filter((row) => row.state === "running" || row.state === "queued")
    .map((row): SubAgent => {
      const run = runOf(row, runs, claimed);
      if (run) claimed.add(run.runId);
      const endue = row.source === "endue" ? s.endue.agents.find((a) => a.id === row.agent) : null;
      return {
        id: row.id,
        source: row.source,
        agent: row.agent,
        name: endue?.name || row.name,
        task: row.task,
        state: row.state === "running" ? "running" : "queued",
        ...startOf(run),
        face: faceKindOf(s, row.source, row.agent),
      };
    });
  const own = runs
    .filter((run) => !claimed.has(run.runId))
    .map(
      (run): SubAgent => ({
        id: run.runId,
        source: "local",
        agent: run.agent,
        name: localName(s.localAgents, run.agent),
        task: run.prompt,
        state: "running",
        ...startOf(run),
        face: faceKindOf(s, "local", run.agent),
      }),
    );
  return [...own, ...helpers];
}

/** The ids of the sub-agents at work now: one moon each. */
export const workingIds = (s: DeskState): string[] =>
  subAgents(s)
    .filter((sub) => sub.state === "running")
    .map((sub) => sub.id);
