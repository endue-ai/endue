// The rows both views show: one for each listener, and how they are narrowed, sorted and grouped.
import { nameOf } from "@endue-ai/owners/kinds.js";

/** The owner kinds, in the order the screen names them. */
export const KINDS = ["run", "agent", "terminal", "container", "app", "shell", "system", "unknown"];

/** The list's columns, in order. */
export const COLUMNS = [
  ...["port", "protocol", "reach", "process", "pid", "owner", "project"],
  ...["age", "cpu", "memory", "command"],
];

/** @typedef {import("./look.js").Answer} Answer */
/** @typedef {Answer["processes"][number]} Process */

/**
 * One listener. What another user's process holds has no process, pid or start time: the system does
 * not say. `since` is when the process started in milliseconds, `memory` is in bytes.
 * @typedef {{ id: string, port: number, protocol: "TCP", address: string,
 *   reach: "local" | "network", process: string | null, pid: number | null, owner: Process["owner"],
 *   project: { name: string, branch: string | null, root: string, repository: string } | null,
 *   folder: string | null, started: string | null, since: number | null, cpu: number | null,
 *   memory: number | null, command: string, left?: Process["left"] }} Row
 * @typedef {{ text?: string, owner?: string, project?: string, run?: string, left?: boolean,
 *   network?: boolean, ports?: number[] }} Filters
 * @typedef {ReturnType<typeof import("./words.js").createWords>} Words
 */

/** How far a bind reaches: this computer, or the network it is on. Beyond that it does not know. */
export const reachOf = (/** @type {string} */ address) =>
  address === "::1" || /^(?:::ffff:)?127\./i.test(address) ? "local" : "network";

const last = (/** @type {string} */ path, /** @type {number} */ parts) =>
  path.split("/").slice(-parts).join("/");

/** A name for each repository: its folder's, with the one above where two are called the same. */
function namesOf(/** @type {Process[]} */ processes) {
  /** @type {Map<string, Set<string>>} */
  const same = new Map();
  for (const { project } of processes) {
    if (!project) continue;
    const name = last(project.repository, 1);
    same.set(name, (same.get(name) ?? new Set()).add(project.repository));
  }
  return (/** @type {string} */ repository) => {
    const name = last(repository, 1);
    return (same.get(name)?.size ?? 0) > 1 ? last(repository, 2) : name;
  };
}

/**
 * The rows of a join: every listener of every process, then those no process holds.
 * @param {Pick<Answer, "processes" | "unheld">} answer
 * @param {"macos" | "linux"} platform
 * @returns {Row[]}
 */
export function rowsOf({ processes, unheld }, platform) {
  const name = namesOf(processes);
  const held = processes.flatMap((one) =>
    (one.listens ?? []).map(({ address, port }) => ({
      ...{ id: `${one.pid}@${one.started} ${port} ${address}`, port, address },
      ...{ protocol: /** @type {const} */ ("TCP"), reach: reachOf(address), pid: one.pid },
      process: nameOf(one.command, platform),
      project: one.project ? { name: name(one.project.repository), ...one.project } : null,
      ...{ owner: one.owner, folder: one.folder ?? null, left: one.left },
      ...{ started: one.started, since: Date.parse(one.started) || null },
      ...{ cpu: one.cpu, memory: one.rss * 1024, command: one.command },
    })),
  );
  const others = unheld.map(({ address, port, owner }) => ({
    ...{ id: `${port} ${address}`, port, address, owner, reach: reachOf(address), command: "" },
    ...{ protocol: /** @type {const} */ ("TCP"), process: null, pid: null, project: null },
    ...{ folder: null, started: null, since: null, cpu: null, memory: null },
  }));
  return [...held, ...others];
}

/** Whether a row is of a project, by its name or a folder of it. */
export const inProject = (/** @type {Row} */ { project }, /** @type {string} */ wanted) =>
  project !== null && [project.name, project.root, project.repository].includes(wanted);

/** Everything of a row a search looks in. */
const textOf = (/** @type {Row} */ row, /** @type {Words} */ say) =>
  [
    ...[row.port, row.address, row.process, row.pid, say.owner(row.owner), ...owned(row)],
    ...[row.project?.name, row.project?.branch, row.folder, row.command],
  ]
    .join(" ")
    .toLowerCase();
const owned = (/** @type {Row} */ { owner }) => Object.values(owner);

/**
 * The rows that every filter lets through, in one pass.
 * @param {Row[]} rows @param {Filters} filters @param {Words} say
 */
export function matching(rows, filters, say) {
  const { owner, project, run, left, network } = filters;
  const words = (filters.text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const ports = filters.ports && new Set(filters.ports);
  return rows.filter((row) => {
    if (owner && row.owner.kind !== owner) return false;
    if (project && !inProject(row, project)) return false;
    if (run && row.owner.runId !== run) return false;
    if (left && !row.left) return false;
    if (network && row.reach !== "network") return false;
    if (ports && !ports.has(row.port)) return false;
    if (words.length === 0) return true;
    const text = textOf(row, say);
    return words.every((word) => text.includes(word));
  });
}

/** What each column sorts by; what is not known comes last either way. */
const VALUES = /** @type {Record<string, (row: Row, say: Words) => string | number | null>} */ ({
  owner: (row, say) => say.owner(row.owner),
  project: ({ project }) => project && `${project.name} ${project.branch ?? ""}`,
  // The youngest first.
  age: ({ since }) => since && -since,
});

/**
 * @param {Row[]} rows @param {{ by: string, down: boolean }} sort @param {Words} say
 */
export function sorted(rows, { by, down }, say) {
  const value = VALUES[by] ?? ((/** @type {any} */ row) => row[by]);
  const keyed = rows.map((row) => ({ row, key: value(row, say) }));
  return keyed
    .sort((a, b) => {
      if ((a.key === null) !== (b.key === null)) return a.key === null ? 1 : -1;
      const order = compare(a.key, b.key) * (down ? -1 : 1);
      return order || a.row.port - b.row.port || compare(a.row.id, b.row.id);
    })
    .map(({ row }) => row);
}

const compare = (/** @type {any} */ a, /** @type {any} */ b) =>
  typeof a === "number" ? a - b : String(a ?? "").localeCompare(String(b ?? ""));

/**
 * The list top to bottom: rows, with a heading before each group of them.
 * @param {Row[]} rows @param {"none" | "project" | "owner"} group @param {Words} say
 * @returns {Array<{ row: Row, group?: undefined } | { group: string, count: number }>}
 */
export function arrange(rows, group, say) {
  if (group === "none") return rows.map((row) => ({ row }));
  /** @type {Map<string, Row[]>} */
  const groups = new Map();
  for (const row of rows) {
    const key = group === "owner" ? row.owner.kind : (row.project?.name ?? "");
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const order =
    group === "owner"
      ? KINDS.filter((kind) => groups.has(kind))
      : [...groups.keys()].sort((a, b) => Number(!a) - Number(!b) || compare(a, b));
  return order.flatMap((key) => {
    const own = groups.get(key) ?? [];
    const title = group === "owner" ? say.kind(key) : key || say.project(null);
    return [{ group: title, count: own.length }, ...own.map((row) => ({ row }))];
  });
}

/**
 * The processes from what owns a row's down to it: up to the run, agent program or terminal tab that
 * owns it, else up to the first process of the line.
 * @param {Row} row @param {import("./look.js").Sample} sample
 */
export function chainOf(row, { answer, holders }) {
  const byPid = new Map(answer.processes.map((one) => [one.pid, one]));
  /** @type {Process[]} */
  const chain = [];
  let at = row.pid === null ? undefined : byPid.get(row.pid);
  while (at && at.pid > 1 && !chain.includes(at)) {
    chain.unshift(at);
    if (holders.has(at.pid) || at.pid === row.owner.pid) break;
    at = byPid.get(at.ppid);
  }
  return chain;
}
