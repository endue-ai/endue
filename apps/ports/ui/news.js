// What changed for the watches between two samples, without the DOM or the bridge. A port's, the
// network's and a project's watch tell changes: their first sample after they are on is only looked
// at. Left behind is a condition: a process is told once when it crosses a threshold, and again only
// after it stopped crossing. What was told is kept for the session, per watch and subject.
import { nameOf } from "@endue-ai/owners/kinds.js";
import { projectOf } from "./left.js";
import { inProject } from "./model.js";

/** @typedef {import("./model.js").Row} Row */
/** @typedef {import("./watches.js").Watch} Watch */
/** @typedef {import("./look.js").Answer["processes"][number]} Process */
/**
 * One change a notice tells.
 * @typedef {{ kind: "taken" | "freed" | "network" | "started" | "ended", port: number,
 *   row?: Row, project?: string } | { kind: "left", port?: undefined, process: Process,
 *   ports: number[], name: string, project: string | null }} News
 */

const MIB = 2 ** 20;
const MINUTE = 60_000;

/** A listener as the watches follow it: its process and port, whatever address it binds. */
const keyOf = (/** @type {Row} */ row) =>
  row.pid === null ? `${row.address} ${row.port}` : `${row.pid}@${row.started} ${row.port}`;

/** The rows of each key, the first of several addresses standing for them. */
function keyed(/** @type {Row[]} */ rows) {
  /** @type {Map<string, Row>} */
  const found = new Map();
  for (const row of rows) if (!found.has(keyOf(row))) found.set(keyOf(row), row);
  return found;
}

/** @param {{ platform: string | undefined }} deps */
export function createNews({ platform }) {
  /** What each watch saw last, by watch id. @type {Map<string, Map<string, Row>>} */
  const seen = new Map();
  /** The left-behind processes already told, by pid and start time. @type {Set<string>} */
  let told = new Set();

  /**
   * The changes of one sample for the watches that are on.
   * @param {Watch[]} watches @param {Row[]} rows @param {Process[]} processes @param {number} now
   * @returns {News[]}
   */
  function of(watches, rows, processes, now) {
    /** @type {News[]} */
    const news = [];
    const on = watches.filter((one) => one.on);
    for (const id of seen.keys()) if (!on.some((one) => one.id === id)) seen.delete(id);
    for (const watch of on) if (watch.kind !== "left") news.push(...changes(watch, rows));
    news.push(...left(on, rows, processes, now));
    return news;
  }

  /** @param {Watch} watch @param {Row[]} rows @returns {News[]} */
  function changes(watch, rows) {
    const now = keyed(rows.filter((row) => holds(watch, row)));
    const before = seen.get(watch.id);
    seen.set(watch.id, now);
    if (!before) return [];
    /** @type {News[]} */
    const news = [];
    if (watch.kind === "port") {
      const port = /** @type {number} */ (watch.port);
      const [first] = now.values();
      if (first && before.size === 0) news.push({ kind: "taken", port, row: first });
      if (!first && before.size > 0) news.push({ kind: "freed", port });
      return news;
    }
    const kind = watch.kind === "network" ? "network" : "started";
    for (const [key, row] of now)
      if (!before.has(key)) news.push({ kind, port: row.port, row, project: watch.project });
    if (watch.kind === "project")
      for (const [key, row] of before)
        if (!now.has(key))
          news.push({ kind: "ended", port: row.port, row, project: watch.project });
    return news;
  }

  /** Whether a row is a subject of a watch. @param {Watch} watch @param {Row} row */
  const holds = (watch, row) =>
    watch.kind === "port"
      ? row.port === watch.port
      : watch.kind === "network"
        ? row.reach === "network"
        : inProject(row, watch.project ?? "");

  /**
   * The left-behind processes that crossed a threshold of a watch that is on, told once for all
   * the left watches. @param {Watch[]} on @param {Row[]} rows @param {Process[]} processes
   * @param {number} now @returns {News[]}
   */
  function left(on, rows, processes, now) {
    const watches = on.filter((one) => one.kind === "left");
    const crossing = processes.filter(
      (one) => one.left && watches.some((watch) => crosses(watch, one, now)),
    );
    const before = told;
    told = new Set(crossing.map((one) => `${one.pid}@${one.started}`));
    return crossing
      .filter((one) => !before.has(`${one.pid}@${one.started}`))
      .map((one) => ({
        ...{ kind: /** @type {const} */ ("left"), process: one },
        ports: [...new Set((one.listens ?? []).map(({ port }) => port))].sort((a, b) => a - b),
        name: nameOf(one.command, /** @type {"macos"} */ (platform)),
        project: projectOf(one, rows)?.name ?? null,
      }));
  }

  return { of };
}

/** Whether a left-behind process is past a watch's age or memory. @param {Watch} watch @param {Process} one @param {number} now */
export function crosses(watch, one, now) {
  const since = Date.parse(one.left?.since ?? "");
  const old = watch.minutes !== undefined && now - since >= watch.minutes * MINUTE;
  const large = watch.megabytes !== undefined && one.rss * 1024 > watch.megabytes * MIB;
  return old || large;
}
