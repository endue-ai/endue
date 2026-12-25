// The join: the readers' rows and the commands' rows, one owner for each process. One pass over each
// of them, and one down the tree of processes, parents before their children.
import { AGENT_PROGRAMS, agentOf, appOf, isInit, isSystem, nameOf } from "./kinds.js";
import { markLeft } from "./left.js";

/** @typedef {import("./types.js").Process} Process */
/** @typedef {import("./types.js").Owner} Owner */
/** @typedef {import("./types.js").Row} Row */
/** @typedef {import("./types.js").Sample} Sample */

/**
 * What holds a process: a run, the nearest agent program (the process itself included), the agent
 * program above it, a desk terminal, and a terminal elsewhere.
 * @typedef {{ run?: Owner, agent?: Owner, above?: Owner, terminal?: Owner, shell?: Owner }} Holds
 */

const SOURCES = /** @type {const} */ ([
  ...["processes", "folders", "listeners", "projects"],
  ...["runs", "terminals", "containers", "sessions"],
]);

/** A desk run names its agent by its catalog id; one agent's program has another name. */
const AGENT_OF_PROGRAM = new Map([["cursor-agent", "cursor"]]);

/**
 * Who owns every process of a sample, which of them nothing holds any more, and what the next
 * sample needs. On a platform without readers the answer is `{ unsupported: true }` and nothing else.
 * @param {Sample} sample
 * @returns {import("./types.js").Answer}
 */
export function join(sample) {
  const { platform, processes } = sample;
  if (platform !== "macos" && platform !== "linux")
    return /** @type {import("./types.js").Answer} */ ({ unsupported: true });
  let steps = 0;
  const step = () => {
    steps += 1;
  };
  const toolless = sample.tools === false;
  const projects = toolless ? undefined : sample.projects;
  const byPid = keyed(
    processes,
    (one) => one.pid,
    (one) => one,
    step,
  );
  const holds = walk(processes, byPid, holdsOf(sample, platform, byPid, step), step);
  const published = publishedPorts(sample.containers ?? [], step);
  const { listens, unheld } = byProcess(sample.listeners ?? [], byPid, published, step);
  const folders = keyed(
    sample.folders ?? [],
    (one) => one.pid,
    (one) => one.folder,
    step,
  );
  const asked = sample.foldersOf && new Set(sample.foldersOf);

  const rows = processes.map((one) => {
    step();
    const held = holds.get(one.pid) ?? {};
    const own = listens.get(one.pid) ?? [];
    /** @type {Row} */
    const row = { ...one, owner: ownerOf(one, held, own, published, sample.user, platform) };
    if (sample.listeners) row.listens = own;
    if (sample.folders && (!asked || asked.has(one.pid))) row.folder = folders.get(one.pid) ?? null;
    const project = row.folder ? projects?.[row.folder] : undefined;
    if (project) row.project = project;
    return row;
  });
  const history = markLeft(rows, {
    ...{ user: sample.user, at: sample.at, history: sample.history, step },
    holder: (row) => {
      const { run, above, terminal } = holds.get(row.pid) ?? {};
      return run ?? above ?? terminal;
    },
    orphan: (row) => isInit(row.ppid, byPid.get(row.ppid), platform),
  });
  return {
    sources: SOURCES.filter((name) => (name === "projects" ? projects : sample[name])),
    projects: toolless ? "no-developer-tools" : projects ? "read" : "not-read",
    ...{ processes: rows, unheld, history, steps },
  };
}

/**
 * A map of rows by a key; a row without one is left out, and the first of two with one key stays.
 * @template T, V
 * @param {T[]} rows
 * @param {(row: T) => number | undefined} key
 * @param {(row: T) => V} value
 * @param {() => void} step
 */
function keyed(rows, key, value, step) {
  /** @type {Map<number, V>} */
  const map = new Map();
  for (const row of rows) {
    step();
    const at = key(row);
    if (at !== undefined && !map.has(at)) map.set(at, value(row));
  }
  return map;
}

/**
 * What holds each process, worked out from what holds its parent. Rows may come in any order, and
 * a table whose parents run in a circle still ends.
 * @param {Process[]} processes
 * @param {Map<number, Process>} byPid
 * @param {(one: Process, parent: Holds) => Holds} holdsOf
 * @param {() => void} step
 */
function walk(processes, byPid, holdsOf, step) {
  /** @type {Map<number, Process[]>} */
  const children = new Map();
  const roots = [];
  for (const one of processes) {
    step();
    if (!byPid.has(one.ppid)) roots.push(one);
    const siblings = children.get(one.ppid);
    if (siblings) siblings.push(one);
    else children.set(one.ppid, [one]);
  }
  /** @type {Map<number, Holds>} */
  const holds = new Map();
  // What no root leads to is in a circle, which starts at its first row.
  for (const start of [...roots, ...processes]) {
    step();
    if (holds.has(start.pid)) continue;
    const queue = [start];
    for (const one of queue) {
      step();
      if (holds.has(one.pid)) continue;
      holds.set(one.pid, holdsOf(one, holds.get(one.ppid) ?? {}));
      for (const child of children.get(one.pid) ?? []) queue.push(child);
    }
  }
  return holds;
}

/**
 * How a process's holders follow from its parent's.
 * @param {Sample} sample
 * @param {"macos" | "linux"} platform
 * @param {Map<number, Process>} byPid
 * @param {() => void} step
 * @returns {(one: Process, parent: Holds) => Holds}
 */
function holdsOf(sample, platform, byPid, step) {
  const agents = new Set([...AGENT_PROGRAMS, ...(sample.agents ?? [])]);
  const sessionOf = newestSessions(sample, step);
  const runs = keyed(
    sample.runs ?? [],
    (run) => run.pid,
    ({ runId, agent, sessionId }) => ({
      ...{ kind: /** @type {const} */ ("run"), runId, agent },
      ...(sessionId ? { sessionId } : {}),
    }),
    step,
  );
  const terminals = keyed(
    sample.terminals ?? [],
    (tab) => tab.pid,
    ({ session, title }) => ({ kind: /** @type {const} */ ("terminal"), session, title }),
    step,
  );
  /** @returns {Owner | undefined} */
  const agent = (/** @type {Process} */ one) => {
    const program = agentOf(one.command, agents);
    if (!program) return undefined;
    const session = sessionOf(program, one.pid);
    return { kind: "agent", program, pid: one.pid, ...(session ? { session } : {}) };
  };
  /** @returns {Owner | undefined} */
  const shell = (/** @type {Process} */ one) => {
    if (one.tty === null) return undefined;
    // The first process with a terminal was started by the one that opened it, unless that ended.
    const opener = byPid.get(one.ppid);
    const known = opener && !isInit(opener.pid, opener, platform);
    return { kind: "shell", terminal: known ? nameOf(opener.command, platform) : null };
  };
  return (one, parent) => ({
    run: runs.get(one.pid) ?? parent.run,
    ...{ agent: agent(one) ?? parent.agent, above: parent.agent },
    terminal: terminals.get(one.pid) ?? parent.terminal,
    shell: parent.shell ?? shell(one),
  });
}

/**
 * The newest session of an agent program in the folder its process runs in.
 * @param {Sample} sample
 * @param {() => void} step
 * @returns {(program: string, pid: number) => string | undefined}
 */
function newestSessions({ sessions = [], folders = [] }, step) {
  /** @type {Map<string, { id: string, at: number }>} */
  const newest = new Map();
  for (const { id, agent, cwd, updatedAt } of sessions) {
    step();
    const at = Date.parse(updatedAt);
    const key = `${agent} ${cwd}`;
    if (!(at <= (newest.get(key)?.at ?? Number.NEGATIVE_INFINITY))) newest.set(key, { id, at });
  }
  if (newest.size === 0) return () => undefined;
  const folderOf = keyed(
    folders,
    (one) => one.pid,
    (one) => one.folder,
    step,
  );
  return (program, pid) =>
    newest.get(`${AGENT_OF_PROGRAM.get(program) ?? program} ${folderOf.get(pid)}`)?.id;
}

/**
 * The container behind each published TCP port (`host:container/tcp`).
 * @param {NonNullable<Sample["containers"]>} containers
 * @param {() => void} step
 */
function publishedPorts(containers, step) {
  /** @type {Map<number, Owner>} */
  const published = new Map();
  for (const { name, image, stack, ports } of containers)
    for (const port of ports) {
      step();
      const [, host] = /^(?:.*:)?(\d+):\d+\/tcp$/.exec(port) ?? [];
      if (host)
        published.set(Number(host), {
          ...{ kind: "container", container: name, image },
          ...(stack ? { stack } : {}),
        });
    }
  return published;
}

/**
 * Each process's listeners, and those no process of the sample holds with their own owner.
 * @param {import("./types.js").Listener[]} listeners
 * @param {Map<number, Process>} byPid
 * @param {Map<number, Owner>} published
 * @param {() => void} step
 */
function byProcess(listeners, byPid, published, step) {
  /** @type {Map<number, Array<{ address: string, port: number }>>} */
  const listens = new Map();
  /** @type {import("./types.js").Answer["unheld"]} */
  const unheld = [];
  for (const { pid, address, port } of listeners) {
    step();
    if (pid === null || !byPid.has(pid)) {
      unheld.push({ address, port, owner: published.get(port) ?? { kind: "unknown" } });
      continue;
    }
    const own = listens.get(pid);
    if (own) own.push({ address, port });
    else listens.set(pid, [{ address, port }]);
  }
  return { listens, unheld };
}

/**
 * The first owner that holds, in the order of the kinds.
 * @param {Process} one
 * @param {Holds} held
 * @param {Array<{ port: number }>} own
 * @param {Map<number, Owner>} published
 * @param {string} user
 * @param {"macos" | "linux"} platform
 * @returns {Owner}
 */
function ownerOf(one, held, own, published, user, platform) {
  const holder = held.run ?? held.agent ?? held.terminal;
  if (holder) return holder;
  for (const { port } of own) {
    const container = published.get(port);
    if (container) return container;
  }
  const app = appOf(one.command, platform);
  if (app) return { kind: "app", name: app };
  if (held.shell) return held.shell;
  if (one.user !== user || isSystem(one.command, platform))
    return { kind: "system", user: one.user };
  return { kind: "unknown" };
}
