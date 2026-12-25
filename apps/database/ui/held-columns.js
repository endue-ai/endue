// The worker's side of column-worker.js (the chart's PG-44, the grid's order and find): the columns
// of one result, each sent once (`data`), and a request's edited and added cells (`overrides`) over
// them. Only relative imports: import maps do not reach a module worker.

/**
 * @typedef {[number, number, string | null][]} Overrides row, column, value
 * @typedef {{ id: number, result: string, data?: Record<number, (string | null)[]>, overrides?: Overrides }} Common
 */

/** The columns a worker holds, read through a request's changes. */
export function heldColumns() {
  /** The result the columns are of, and its columns by index. */
  let held = { result: "", columns: /** @type {Map<number, (string | null)[]>} */ (new Map()) };

  /** Take a request's columns and changes: which columns are held, and a cell's value. */
  return (/** @type {Common} */ request) => {
    if (held.result !== request.result) held = { result: request.result, columns: new Map() };
    for (const [col, values] of Object.entries(request.data ?? {}))
      held.columns.set(Number(col), values);
    /** @type {Map<number, Map<number, string | null>>} */
    const changed = new Map();
    for (const [row, col, value] of request.overrides ?? []) {
      const cells = changed.get(row) ?? new Map();
      cells.set(col, value);
      changed.set(row, cells);
    }
    const { columns } = held;
    const value = (/** @type {number} */ row, /** @type {number} */ col) => {
      const cells = changed.get(row);
      if (cells?.has(col)) return cells.get(col) ?? null;
      return columns.get(col)?.[row] ?? null;
    };
    return { has: (/** @type {number} */ col) => columns.has(col), value };
  };
}
