// Whether anything still holds a process, and what one sample keeps for the next.

/** @typedef {import("./types.js").Row} Row */
/** @typedef {import("./types.js").Owner} Owner */

/** What a process is across samples: a pid is used again, and then the start time differs. */
const identity = (/** @type {Row} */ row) => `${row.pid}@${row.started}`;

/**
 * Marks the rows nothing holds any more, and answers what the next sample needs. A row is left when
 * it is the person's own, an init process is its parent, it holds no terminal, no application,
 * system, container, run or desk terminal has it, and either another process that held it has ended
 * or it listens from a project's folder.
 * @param {Row[]} rows
 * @param {{ user: string, at: string, history?: import("./types.js").History,
 *   holder: (row: Row) => Owner | undefined, orphan: (row: Row) => boolean,
 *   step: () => void }} sample `holder` is the run, agent or desk terminal that holds a row now
 * @returns {import("./types.js").History}
 */
export function markLeft(rows, { user, at, history = {}, holder, orphan, step }) {
  /** @type {import("./types.js").History} */
  const kept = {};
  for (const row of rows) {
    step();
    const before = history[identity(row)];
    const was = holder(row) ?? before?.was;
    const free = row.owner.kind === "unknown" || row.owner.kind === "agent";
    const alone = free && row.user === user && row.tty === null && orphan(row);
    const rule = alone ? ruleOf(row, was) : undefined;
    if (rule) {
      const since = before?.left?.rule === rule ? before.left.since : at;
      row.left = { rule, since, ...(rule === "owner-ended" ? { was } : {}) };
      kept[identity(row)] = { ...(was ? { was } : {}), left: { rule, since } };
    } else if (was) kept[identity(row)] = { was };
  }
  return kept;
}

/**
 * Which rule leaves a process that is on its own. Without a readable folder it has no project.
 * @param {Row} row
 * @param {Owner | undefined} was
 */
function ruleOf(row, was) {
  if (was) return "owner-ended";
  return row.project && row.listens?.length ? "project-listener" : undefined;
}
