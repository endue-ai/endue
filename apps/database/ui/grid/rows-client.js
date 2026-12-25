// Where the grid's order and find run: in the frame for a result of up to 10,000 rows, else in the
// grid's worker (worker.js, column-worker.js). Without a worker (the unit tests, a frame that
// cannot start one) the same functions run in the frame. Answers in the frame come back as they
// are, the worker's as a promise; the grid draws only the answer to its latest question.

import { columnWorker } from "../column-worker.js";
import { countChanges } from "../edit/pending.js";
import { valueAt } from "../grid-model.js";
import { t } from "../strings/index.js";
import { findMatches, orderRows } from "./rows.js";

/**
 * @typedef {import("../engines/common.js").ResultSet} ResultSet
 * @typedef {import("../edit/pending.js").Changes} Changes
 * @typedef {import("../column-worker.js").StartWorker} StartWorker
 * @typedef {Omit<import("./rows.js").OrderInput, "value" | "count">} OrderAsk
 * @typedef {Omit<import("./rows.js").FindInput, "value">} FindAsk
 * @typedef {{ matches: Int32Array, count: number }} Found
 */

export const LARGE = 10_000;

/**
 * @param {StartWorker | undefined} startWorker
 * @param {number} [threshold] Rows past which the worker answers.
 */
export function createRowsClient(startWorker, threshold = LARGE) {
  const remote = columnWorker(
    startWorker,
    new URL("./worker.js", import.meta.url),
    "Database grid",
    () => t("grid.rowsClient.theGridSWorkerStopped"),
  );
  /** The last order of a set with no pending change, and what it answers: a draw asks again. */
  /** @type {WeakMap<ResultSet, { key: string, got: number[] | Promise<number[]> }>} */
  const orders = new WeakMap();

  const value =
    (/** @type {ResultSet} */ set, /** @type {Changes | null} */ changes) =>
    (/** @type {number} */ row, /** @type {number} */ col) =>
      valueAt(set, changes, row, col).value;

  /** @returns {number[] | Promise<number[]>} */
  const ordered = (
    /** @type {ResultSet} */ set,
    /** @type {Changes | null} */ changes,
    /** @type {OrderAsk} */ input,
  ) => {
    const to = set.rows.length > threshold ? remote.started() : undefined;
    const busy = input.sort.length > 0 || input.filters.length > 0 || input.text.trim() !== "";
    if (!to || !busy)
      return orderRows({ ...input, count: set.rows.length, value: value(set, changes) });
    const columns = [
      ...input.sort.map((s) => s.column),
      ...input.filters.map((f) => f.column),
      ...(input.text.trim() ? input.search : []),
    ];
    return remote
      .ask(to, set, changes, columns, {
        kind: "order",
        count: set.rows.length,
        ...input,
      })
      .then((reply) => Array.from(/** @type {{ order: Int32Array }} */ (reply).order));
  };

  return {
    /**
     * The result rows kept, in order (without the added rows).
     * @param {ResultSet} set @param {Changes | null} changes @param {OrderAsk} input
     * @returns {number[] | Promise<number[]>}
     */
    order(set, changes, input) {
      if (changes && countChanges(changes) > 0) return ordered(set, changes, input);
      const key = JSON.stringify(input);
      const last = orders.get(set);
      if (last?.key === key) return last.got;
      const entry = { key, got: ordered(set, changes, input) };
      orders.set(set, entry);
      if (!Array.isArray(entry.got))
        entry.got.then(
          (got) => {
            entry.got = got;
          },
          () => orders.get(set) === entry && orders.delete(set),
        );
      return entry.got;
    },
    /**
     * Where a text is among the cells on screen.
     * @param {ResultSet} set @param {Changes | null} changes @param {FindAsk} input
     * @returns {Found | Promise<Found>}
     */
    find(set, changes, input) {
      const to = set.rows.length > threshold ? remote.started() : undefined;
      if (!to) return findMatches({ ...input, value: value(set, changes) });
      const order = Int32Array.from(input.order);
      return remote
        .ask(to, set, changes, input.search, { kind: "find", ...input, order })
        .then((reply) => /** @type {Found} */ (reply));
    },
    /** A console closed: an idle worker goes, with the columns it holds. */
    release: remote.release,
  };
}
