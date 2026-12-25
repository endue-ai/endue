// What ran on each connection, newest first, in the app's store: the statement, when, how long,
// and how it ended (rows, or the error's first words). Results are never kept, nor statements that
// look like they carry a password (CREATE USER ... PASSWORD, IDENTIFIED BY). Starred queries are
// kept apart, by name, per connection, until they are unstarred or the connection is removed. Both
// are the connection's for every database of its server, each entry naming the database it ran
// on (PG-13): a reference to another database is kept under its connection's id.

import { baseOf } from "./databases.js";
import { t } from "./strings/index.js";

/**
 * @typedef {{ at: string, sql: string, ms: number, ok: boolean, summary: string, console?: string, database?: string }} Entry
 *   `console` is the id of the console it ran in (ADR 0286); `database` the PostgreSQL database.
 * @typedef {{ name: string, sql: string, at: string, database?: string }} Saved
 * @typedef {Pick<import("@endue-ai/app-sdk").AppBridge, "call">} Bridge
 */

const LIMIT = 60 * 1024;
const SQL_MAX = 4096;
const SECRET = /\b(?:PASSWORD|IDENTIFIED\s+(?:BY|WITH)|ENCRYPTED|SECRET|TOKEN)\b/iu;

const keyOf = (/** @type {string} */ connection) => `history:${baseOf(connection)}`;
const savedKey = (/** @type {string} */ connection) => `saved:${baseOf(connection)}`;

/** Whether a statement may be kept. */
export function keepable(/** @type {string} */ sql) {
  return !SECRET.test(sql);
}

/**
 * The first of `list` whose JSON fits in `limit` characters; at least one.
 * @template T
 * @param {T[]} list @param {number} limit
 */
export function fitting(list, limit) {
  let size = 1;
  let count = 0;
  for (const entry of list) {
    size += JSON.stringify(entry).length + 1;
    if (count > 0 && size > limit) break;
    count++;
  }
  return list.slice(0, count);
}

/**
 * @param {Bridge} bridge
 * @param {string} connection
 * @returns {Promise<Entry[]>}
 */
export async function readHistory(bridge, connection) {
  const kept = await bridge.call("store.get", { key: keyOf(connection) }).catch(() => ({}));
  return Array.isArray(kept.value) ? /** @type {Entry[]} */ (kept.value) : [];
}

/**
 * Add entries (oldest first) in front of the kept ones, at most `max`, within the store's size.
 * @param {Bridge} bridge
 * @param {string} connection
 * @param {Entry[]} entries
 * @param {number} max
 */
export async function addHistory(bridge, connection, entries, max) {
  const fresh = entries
    .filter((entry) => keepable(entry.sql))
    .map((entry) => ({ ...entry, sql: entry.sql.slice(0, SQL_MAX) }))
    .reverse();
  if (fresh.length === 0 || max === 0) return;
  const all = [...fresh, ...(await readHistory(bridge, connection))].slice(0, max);
  const list = fitting(all, LIMIT);
  await bridge.call("store.set", { key: keyOf(connection), value: list }).catch(() => {});
}

/** Forget a connection's history and starred queries, when the connection is removed. */
export async function clearHistory(/** @type {Bridge} */ bridge, /** @type {string} */ connection) {
  await bridge.call("store.set", { key: keyOf(connection), value: [] }).catch(() => {});
  await bridge.call("store.set", { key: savedKey(connection), value: [] }).catch(() => {});
}

/** A connection's starred queries, by name. @returns {Promise<Saved[]>} */
export async function readSaved(/** @type {Bridge} */ bridge, /** @type {string} */ connection) {
  const kept = await bridge.call("store.get", { key: savedKey(connection) }).catch(() => ({}));
  return Array.isArray(kept.value) ? /** @type {Saved[]} */ (kept.value) : [];
}

/**
 * Star a query under a name (one of the same name is replaced). It must fit the store with the
 * others, and carry no password.
 * @param {Bridge} bridge
 * @param {string} connection
 * @param {{ name: string, sql: string, at?: string, database?: string }} query
 */
export async function saveQuery(bridge, connection, query) {
  const name = query.name.trim().slice(0, 80);
  if (!name) throw new Error(t("history.aStarredQueryNeedsAName"));
  if (!keepable(query.sql)) throw new Error(t("history.thisQueryLooksLikeItHolds"));
  if (query.sql.length > SQL_MAX * 4) throw new Error(t("history.thisQueryIsTooLongTo"));
  const others = (await readSaved(bridge, connection)).filter((s) => s.name !== name);
  const at = query.at ?? new Date().toISOString();
  const kept = {
    name,
    sql: query.sql,
    at,
    ...(query.database ? { database: query.database } : {}),
  };
  const list = [kept, ...others].sort((a, b) => a.name.localeCompare(b.name));
  if (JSON.stringify(list).length > LIMIT)
    throw new Error(t("history.tooManyStarredQueriesUnstarSome"));
  await bridge.call("store.set", { key: savedKey(connection), value: list });
  return name;
}

/** Unstar a query by name. */
export async function removeSaved(
  /** @type {Bridge} */ bridge,
  /** @type {string} */ connection,
  /** @type {string} */ name,
) {
  const list = (await readSaved(bridge, connection)).filter((s) => s.name !== name);
  await bridge.call("store.set", { key: savedKey(connection), value: list });
}
