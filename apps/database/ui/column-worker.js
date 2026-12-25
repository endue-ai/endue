// The frame's side of a worker that counts over a result's columns (the chart's PG-44, the grid's
// order and find): started with the SDK's startWorker the first time a large result needs it, and
// sent each column it needs once per result set, never the rows, and the edited and added cells
// with each request. Its answers come back as promises; when it stops, every waiting answer fails
// and the next question starts it again. Its side is held-columns.js.

import { valueAt } from "./grid-model.js";

/**
 * @typedef {import("./engines/common.js").ResultSet} ResultSet
 * @typedef {import("./edit/pending.js").Changes} Changes
 * @typedef {(url: URL, options?: { name?: string }) => Worker} StartWorker
 */

/**
 * @param {StartWorker | undefined} startWorker
 * @param {URL} url The worker's module.
 * @param {string} name
 * @param {() => string} stopped What a waiting answer fails with when the worker stops.
 */
export function columnWorker(startWorker, url, name, stopped) {
  /** @type {Worker | undefined} */
  let worker;
  let next = 0;
  /** @type {Map<number, { resolve(value: any): void, reject(error: unknown): void }>} */
  const pending = new Map();
  /** @type {WeakMap<ResultSet, string>} */
  const ids = new WeakMap();
  /** The set the worker holds columns of, and which. */
  let held = { result: "", sent: /** @type {Set<number>} */ (new Set()) };

  const forget = () => {
    worker = undefined;
    held = { result: "", sent: new Set() };
  };

  /** The worker's id of a result set. */
  const idOf = (/** @type {ResultSet} */ set) => {
    let id = ids.get(set);
    if (!id) {
      id = `set-${++next}`;
      ids.set(set, id);
    }
    return id;
  };

  return {
    /** The worker, started now if it is not; none when there is no way to start one. */
    started() {
      if (worker || !startWorker) return worker;
      try {
        worker = startWorker(url, { name });
      } catch {
        return undefined;
      }
      worker.onmessage = ({ data }) => {
        const entry = pending.get(data.id);
        pending.delete(data.id);
        if (!entry) return;
        if ("error" in data) entry.reject(new Error(data.error));
        else entry.resolve(data);
      };
      worker.onerror = () => {
        for (const entry of pending.values()) entry.reject(new Error(stopped()));
        pending.clear();
        forget();
      };
      return worker;
    },
    /**
     * Ask the started worker, sending the columns it lacks and the cells that changed.
     * @param {Worker} to @param {ResultSet} set @param {Changes | null} changes
     * @param {number[]} columns @param {Record<string, unknown>} request
     * @returns {Promise<any>}
     */
    ask(to, set, changes, columns, request) {
      const result = idOf(set);
      if (held.result !== result) held = { result, sent: new Set() };
      /** @type {Record<number, (string | null)[]>} */
      const data = {};
      for (const col of columns)
        if (!held.sent.has(col)) {
          data[col] = set.rows.map((row) => row[col] ?? null);
          held.sent.add(col);
        }
      /** @type {[number, number, string | null][]} */
      const overrides = [];
      if (changes) {
        for (const [row, cells] of changes.updates)
          for (const col of cells.keys())
            overrides.push([row, col, valueAt(set, changes, row, col).value]);
        changes.inserts.forEach((_, i) => {
          const row = set.rows.length + i;
          for (const col of columns)
            overrides.push([row, col, valueAt(set, changes, row, col).value]);
        });
      }
      const id = ++next;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        to.postMessage({ id, result, data, overrides, ...request });
      });
    },
    /** A console closed: an idle worker goes, with the columns it holds. */
    release() {
      if (pending.size > 0) return;
      worker?.terminate();
      forget();
    },
  };
}
