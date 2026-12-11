// What each of the app's commands does. The palette, an agent, a key and a press all run these.
import { inProject, KINDS } from "./model.js";

/** @typedef {import("./model.js").Row} Row */
/** @typedef {import("./model.js").Filters} Filters */

const MAX_PORT = 65_535;
const FIRST_FREE = 1024;

/** A row as an agent is answered it. */
export const answerOf = (/** @type {Row} */ row) => ({
  ...{ port: row.port, protocol: "tcp", address: row.address },
  reach: row.reach === "local" ? "this computer only" : "your network",
  ...{ process: row.process, pid: row.pid, started: row.started, owner: row.owner },
  project: row.project && {
    ...{ name: row.project.name, branch: row.project.branch, folder: row.project.root },
  },
  ...{ cpu: row.cpu, memory: row.memory, command: row.command },
  ...(row.left ? { left: row.left } : {}),
});

/**
 * The free ports nearest to `near`, the nearest first and the higher of two as near.
 * @param {Set<number>} taken @param {number} near @param {number} count
 */
function freePorts(taken, near, count) {
  const free = (/** @type {number} */ port) =>
    port >= FIRST_FREE && port <= MAX_PORT && !taken.has(port);
  /** @type {number[]} */
  const found = [];
  for (let away = 0; away <= MAX_PORT && found.length < count; away += 1)
    found.push(...[...new Set([near + away, near - away])].filter(free));
  return found.slice(0, count);
}

/** The one after `now`, then none, then the first again. */
const following = (/** @type {string[]} */ names, /** @type {string | undefined} */ now) =>
  names[now === undefined ? 0 : names.indexOf(now) + 1];

/**
 * @param {{
 *   rows: () => Row[],
 *   filters: () => Filters,
 *   narrow: (filters: Filters) => void,
 *   find: () => void,
 *   newest: () => Promise<{ at: number, rows: Row[] }>,
 *   t: (id: string, params?: Record<string, string | number>) => string,
 * }} app `newest` answers rows no older than the pace; `find` puts the keys in the text field
 * @returns {Record<string, (args: any) => any>}
 */
export function commandsOf({ rows, filters, narrow, find, newest, t }) {
  /** A whole number an agent gave, or what stands for it. */
  function whole(
    /** @type {any} */ value,
    /** @type {number} */ max,
    /** @type {number} */ otherwise,
  ) {
    const given = value ?? otherwise;
    if (Number.isInteger(given) && given >= 1 && given <= max) return given;
    throw new Error(t("wrong.number", { min: 1, max }));
  }
  const change = (/** @type {Filters} */ more) => narrow({ ...filters(), ...more });
  /** An owner kind the app knows. */
  const kind = (/** @type {string | undefined} */ owner) => {
    if (!owner || KINDS.includes(owner)) return owner;
    throw new Error(t("wrong.owner", { kinds: KINDS.join(", ") }));
  };
  const kinds = () => KINDS.filter((one) => rows().some(({ owner }) => owner.kind === one));

  return {
    "endue.ports.list": async ({ project, owner, run }) => {
      kind(owner);
      const newer = await newest();
      const listeners = newer.rows
        .filter((row) => !project || inProject(row, project))
        .filter((row) => !owner || row.owner.kind === owner)
        .filter((row) => !run || row.owner.runId === run);
      return { at: new Date(newer.at).toISOString(), listeners: listeners.map(answerOf) };
    },
    "endue.ports.who": async (args) => {
      const port = whole(args.port, MAX_PORT, 0);
      const listeners = (await newest()).rows.filter((row) => row.port === port);
      if (listeners.length === 0) return { port, free: true };
      return { port, free: false, listeners: listeners.map(answerOf) };
    },
    "endue.ports.free": async (args) => {
      const near = whole(args.near, MAX_PORT, 3000);
      const count = whole(args.count, 20, 1);
      const taken = new Set((await newest()).rows.map(({ port }) => port));
      return { ports: freePorts(taken, near, count) };
    },
    "endue.ports.open": (args) => {
      kind(args.owner);
      if (Object.keys(args).length > 0) narrow(args);
    },
    "endue.ports.filter-text": ({ text }) => {
      if (text === undefined) find();
      else change({ text });
    },
    "endue.ports.filter-owner": ({ owner = following(kinds(), filters().owner) }) =>
      change({ owner: kind(owner) }),
    "endue.ports.filter-project": ({
      project = following(projectsOf(rows()), filters().project),
    }) => change({ project }),
    "endue.ports.filter-left": ({ on = !filters().left }) => change({ left: on }),
    "endue.ports.filter-network": ({ on = !filters().network }) => change({ network: on }),
  };
}

/** The projects rows are of, by name. */
export const projectsOf = (/** @type {Row[]} */ rows) =>
  [...new Set(rows.flatMap(({ project }) => (project ? [project.name] : [])))].sort((a, b) =>
    a.localeCompare(b),
  );
