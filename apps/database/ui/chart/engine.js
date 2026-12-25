// What the chart's worker answers (PG-44, worker.js), and the frame too when it has none: a
// selection's totals and a chart's groups over the columns of one result, each column sent once per
// result (`data`), edited and added cells with each request (`overrides`). Only relative imports:
// import maps do not reach a module worker.

import { heldColumns } from "../held-columns.js";
import { t } from "../strings/index.js";
import { groupChart, totalsOf } from "./aggregate.js";

/**
 * @typedef {import("../held-columns.js").Common} Common
 * @typedef {Common & { kind: "totals", rows: ArrayLike<number>, columns: number[] }} TotalsRequest
 * @typedef {Common & { kind: "chart", count: number, columns: string[], settings: import("./aggregate.js").Settings }} ChartRequest
 * @typedef {TotalsRequest | ChartRequest} Request
 * @typedef {{ id: number, totals: import("./aggregate.js").Totals } | { id: number, chart: import("./aggregate.js").ChartData } | { id: number, error: string }} Reply
 */

export function createChartEngine() {
  const take = heldColumns();

  /** @param {Request} request @returns {Reply} */
  const answer = (request) => {
    const { id } = request;
    const { has, value } = take(request);
    if (request.kind === "totals") {
      const { rows, columns: cols } = request;
      for (const col of cols)
        if (!has(col))
          return { id, error: t("chart.engine.theChartSWorkerHasNo", { col: String(col) }) };
      const values = function* () {
        for (const col of cols)
          for (let i = 0; i < rows.length; i++) yield value(rows[i] ?? 0, col);
      };
      return { id, totals: totalsOf(values()) };
    }
    const { count, columns: names, settings } = request;
    return { id, chart: groupChart({ count, value, columns: names, settings }) };
  };
  return { answer };
}
