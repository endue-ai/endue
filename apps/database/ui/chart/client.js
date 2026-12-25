// Where totals and charts are counted (PG-44): in the frame for up to 20,000 cells, else in the
// chart's worker (worker.js, column-worker.js). Without a worker (the unit tests, a frame that
// cannot start one) the same engine answers in the frame. Answers in the frame come back as they
// are, the worker's as a promise.

import { columnWorker } from "../column-worker.js";
import { valueAt } from "../grid-model.js";
import { t } from "../strings/index.js";
import { groupChart, totalsOf } from "./aggregate.js";

/**
 * @typedef {import("../engines/common.js").ResultSet} ResultSet
 * @typedef {import("../edit/pending.js").Changes} Changes
 * @typedef {import("./aggregate.js").Totals} Totals
 * @typedef {import("./aggregate.js").ChartData} ChartData
 * @typedef {import("./aggregate.js").Settings} Settings
 * @typedef {import("../column-worker.js").StartWorker} StartWorker
 */

export const LARGE = 20_000;

/**
 * @param {StartWorker | undefined} startWorker
 * @param {number} [threshold] Cells past which the worker counts.
 */
export function createChartClient(startWorker, threshold = LARGE) {
  const remote = columnWorker(
    startWorker,
    new URL("./worker.js", import.meta.url),
    "Database chart",
    () => t("chart.client.theChartSWorkerStopped"),
  );

  return {
    /**
     * The totals of a selection: result rows (pending changes in) by result columns.
     * @param {ResultSet} set @param {Changes | null} changes
     * @param {ArrayLike<number>} rows @param {number[]} columns
     * @returns {Totals | Promise<Totals>}
     */
    totals(set, changes, rows, columns) {
      const to = rows.length * columns.length > threshold ? remote.started() : undefined;
      if (to)
        return remote
          .ask(to, set, changes, columns, {
            kind: "totals",
            rows: Int32Array.from(rows),
            columns,
          })
          .then((reply) => reply.totals);
      const values = function* () {
        for (const col of columns)
          for (let i = 0; i < rows.length; i++)
            yield valueAt(set, changes, rows[i] ?? 0, col).value;
      };
      return totalsOf(values());
    },
    /**
     * A chart's data from a result as it was fetched.
     * @param {ResultSet} set @param {Settings} settings
     * @returns {ChartData | Promise<ChartData>}
     */
    chart(set, settings) {
      const used = [settings.x, settings.y, settings.series]
        .map((name) => (name ? set.columns.indexOf(name) : -1))
        .filter((c) => c >= 0);
      const to = set.rows.length * used.length > threshold ? remote.started() : undefined;
      const count = set.rows.length;
      if (to)
        return remote
          .ask(to, set, null, used, {
            kind: "chart",
            count,
            columns: set.columns,
            settings,
          })
          .then((reply) => reply.chart);
      const value = (/** @type {number} */ row, /** @type {number} */ col) =>
        set.rows[row]?.[col] ?? null;
      return groupChart({ count, value, columns: set.columns, settings });
    },
    /** A console closed: an idle worker goes, with the columns it holds. */
    release: remote.release,
  };
}

/** @type {WeakMap<StartWorker, ReturnType<typeof createChartClient>>} */
const shared = new WeakMap();
/** @type {ReturnType<typeof createChartClient> | undefined} */
let inFrame;

/** The page's one client for a worker starter (one for the frame when there is none). */
export function chartClient(/** @type {StartWorker | undefined} */ startWorker) {
  if (!startWorker) {
    inFrame ??= createChartClient(undefined);
    return inFrame;
  }
  let client = shared.get(startWorker);
  if (!client) {
    client = createChartClient(startWorker);
    shared.set(startWorker, client);
  }
  return client;
}
