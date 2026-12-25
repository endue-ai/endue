// What runs under a terminal's shell, read from the desk's own list of its processes
// (`desk.processes`, ADR 0464): the programs the shell started and theirs. A shell with nothing
// under it is at its prompt, whatever was typed into it before. Without this a shell that sends no
// prompt marks (OSC 133) looked busy for ever after its first command. No DOM and no SDK.
import { isShell } from "./shell.js";

/** @typedef {{ pid: number, parentPid: number, name: string }} Row */

/** The desk's command that lists its processes, with each one's parent. */
export const PROCESSES = "desk.processes";

/**
 * A helper a shell keeps beside its prompt that is no work of the person's: the status daemon of a
 * prompt theme (powerlevel10k's), which runs for as long as the shell does.
 */
const BESIDE = /^gitstatusd/iu;

/**
 * The rows of a `desk.processes` answer that are well formed; undefined when it is none.
 * @param {unknown} answer
 * @returns {Row[] | undefined}
 */
export function rowsOf(answer) {
  const listed = /** @type {{ processes?: unknown } | null | undefined} */ (answer)?.processes;
  if (!Array.isArray(listed)) return undefined;
  return listed.filter(
    (row) =>
      row &&
      Number.isInteger(row.pid) &&
      Number.isInteger(row.parentPid) &&
      typeof row.name === "string",
  );
}

/**
 * The programs that run under the process `pid`, by name, nearest first: each one it started that
 * counts as work. A helper beside the prompt does not, nor does a shell with nothing under it (a
 * prompt theme's worker, or a shell the person started and left at its prompt); a shell with work
 * under it is not named, its program is. A list that loops or repeats is walked once.
 * @param {readonly Row[]} rows
 * @param {number} pid
 * @returns {string[]}
 */
export function under(rows, pid) {
  /** @type {Map<number, Row[]>} */
  const children = new Map();
  for (const row of rows) {
    if (row.pid === row.parentPid) continue;
    const list = children.get(row.parentPid);
    if (list) list.push(row);
    else children.set(row.parentPid, [row]);
  }
  // Every process under `pid`, level by level; a helper beside the prompt is left out with all
  // that is under it.
  /** @type {Row[]} */
  const found = [];
  const seen = new Set([pid]);
  for (let level = children.get(pid) ?? []; level.length > 0; ) {
    /** @type {Row[]} */
    const next = [];
    for (const row of level) {
      if (seen.has(row.pid)) continue;
      seen.add(row.pid);
      if (BESIDE.test(row.name)) continue;
      found.push(row);
      for (const child of children.get(row.pid) ?? []) next.push(child);
    }
    level = next;
  }
  // From the farthest in: a program is work, a shell only with work under it.
  const works = new Set();
  for (let i = found.length - 1; i >= 0; i--) {
    const row = /** @type {Row} */ (found[i]);
    const below = (children.get(row.pid) ?? []).some((child) => works.has(child.pid));
    if (!isShell(row.name) || below) works.add(row.pid);
  }
  return found.filter((row) => works.has(row.pid) && !isShell(row.name)).map((row) => row.name);
}
