// What is left behind, as an agent is answered it (endue.ports.left) and as the sweep lists it: each
// process PT-01 marks left, with its ports, rule, since, what it was and why, in a sentence.
import { nameOf } from "@endue-ai/owners/kinds.js";
import { KINDS } from "./model.js";

/** @typedef {import("./look.js").Answer["processes"][number]} Process */
/** @typedef {import("./model.js").Row} Row */
/**
 * @typedef {{ pid: number, process: string, started: string, owner: Process["owner"],
 *   project: { name: string, branch: string | null, folder: string } | null, ports: number[],
 *   memory: number, command: string, rule: string, since: string, was?: object,
 *   reason: string }} Left
 */

/** A process's project, named as its rows name it, or by the last part of its repository. */
export function projectOf(/** @type {Process} */ one, /** @type {Row[]} */ rows) {
  if (!one.project) return null;
  const name =
    rows.find(({ pid }) => pid === one.pid)?.project?.name ??
    one.project.repository.split("/").pop() ??
    "";
  return { name, branch: one.project.branch, folder: one.project.root };
}

/**
 * Every process left behind in a sample, by pid. Command lines are as the library masked them.
 * @param {Process[]} processes @param {Row[]} rows
 * @param {{ say: ReturnType<typeof import("./words.js").createWords>, platform: string | undefined }} deps
 * @returns {Left[]}
 */
export function leftOf(processes, rows, { say, platform }) {
  return processes
    .filter((one) => one.left)
    .sort((a, b) => a.pid - b.pid)
    .map((one) => {
      const left = /** @type {NonNullable<Process["left"]>} */ (one.left);
      const project = projectOf(one, rows);
      return {
        ...{ pid: one.pid, process: nameOf(one.command, /** @type {"macos"} */ (platform)) },
        ...{ started: one.started, owner: one.owner, project },
        ports: [...new Set((one.listens ?? []).map(({ port }) => port))].sort((a, b) => a - b),
        ...{ memory: one.rss * 1024, command: one.command, rule: left.rule, since: left.since },
        ...(left.was ? { was: left.was } : {}),
        reason: say.left({ left, project }),
      };
    });
}

/**
 * Those of a project, an owner or a run: the owner it has now or the one it had.
 * @param {Left[]} left @param {{ project?: string, owner?: string, run?: string }} filters
 * @param {(id: string, params?: Record<string, string | number>) => string} t
 */
export function narrowLeft(left, { project, owner, run }, t) {
  if (owner && !KINDS.includes(owner))
    throw new Error(t("wrong.owner", { kinds: KINDS.join(", ") }));
  const had = (/** @type {Left} */ one) => /** @type {Record<string, unknown>} */ (one.was ?? {});
  return left.filter(
    (one) =>
      (!project ||
        (one.project !== null && [one.project.name, one.project.folder].includes(project))) &&
      (!owner || one.owner.kind === owner || had(one).kind === owner) &&
      (!run || one.owner.runId === run || had(one).runId === run),
  );
}
