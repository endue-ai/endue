// What the history draws, from the rows of desk.agents.usage (#863): the span's totals, one bar per
// program, model or project stacked by kind of token, the day and hour grid, and the sessions as a
// table that sorts. Every view adds up the same tokens, so a total never depends on the grouping.

/** The kinds of token, in the order a bar stacks them. */
export const KINDS = /** @type {const} */ (["input", "output", "cacheRead", "cacheWrite"]);
/** The ways the bars group. */
export const GROUPS = /** @type {const} */ (["program", "model", "project"]);

/**
 * @typedef {typeof KINDS[number]} Kind
 * @typedef {typeof GROUPS[number]} Grouping
 * @typedef {Record<Kind, number>} Kinds
 * @typedef {{
 *   agent: "claude" | "codex", account: string, day?: string, hour?: string, session?: string,
 *   model?: string, project?: string, title?: string, branch?: string, input: number,
 *   output: number, cacheRead: number, cacheWrite: number, reasoning?: number, turns: number,
 *   side: number, firstAt: string, lastAt: string,
 * }} UsageRow
 * @typedef {{ key: string, agent?: UsageRow["agent"], kinds: Kinds, total: number }} Bar
 * @typedef {{
 *   id: string, agent: UsageRow["agent"], account: string, title: string, project: string,
 *   branch: string, model: string, input: number, output: number, cache: number, side: number,
 *   total: number, row: UsageRow,
 * }} SessionRow
 */

const none = () => /** @type {Kinds} */ ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

/** Every token of a row: reasoning is a part of output, so it is not added again. */
export const tokensOf = (/** @type {Pick<UsageRow, Kind>} */ row) =>
  row.input + row.output + row.cacheRead + row.cacheWrite;

/** The rows of one account, or all of them. @param {UsageRow[]} rows @param {string} [account] */
export const only = (rows, account) =>
  account ? rows.filter((row) => row.account === account) : rows;

/** The sum of each kind over `rows`. @param {UsageRow[]} rows */
export function totals(rows) {
  const sum = none();
  for (const row of rows) for (const kind of KINDS) sum[kind] += row[kind];
  return { kinds: sum, total: tokensOf(sum) };
}

/**
 * One bar per group, the largest first: by program from any rows, by model from the model rows,
 * by project from the project rows.
 * @param {UsageRow[]} rows
 * @param {Grouping} by
 * @returns {Bar[]}
 */
export function bars(rows, by) {
  /** @type {Map<string, Bar>} */
  const groups = new Map();
  for (const row of rows) {
    const key = by === "program" ? row.agent : ((by === "model" ? row.model : row.project) ?? "");
    const bar = groups.get(key) ?? { key, kinds: none(), total: 0 };
    if (by !== "project") bar.agent = row.agent;
    for (const kind of KINDS) bar.kinds[kind] += row[kind];
    bar.total = tokensOf(bar.kinds);
    groups.set(key, bar);
  }
  return [...groups.values()].sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
}

/**
 * Tokens by local day and hour over the span's days, from the hour rows.
 * @param {UsageRow[]} rows
 * @param {Date[]} days the span's local midnights
 */
export function heat(rows, days) {
  const index = new Map(days.map((day, at) => [day.toDateString(), at]));
  const cells = days.map(() => Array.from({ length: 24 }, () => 0));
  let most = 0;
  for (const row of rows) {
    if (!row.hour) continue;
    const at = new Date(row.hour);
    const day = index.get(at.toDateString());
    if (day === undefined) continue;
    const line = cells[day];
    if (!line) continue;
    line[at.getHours()] = (line[at.getHours()] ?? 0) + tokensOf(row);
    most = Math.max(most, line[at.getHours()] ?? 0);
  }
  return { days, cells, most };
}

/** The share of what was read in that came from the cache. @param {Pick<UsageRow, Kind>} row */
export function cacheShare(row) {
  const read = row.input + row.cacheRead + row.cacheWrite;
  return read === 0 ? 0 : row.cacheRead / read;
}

/** The session rows as the table shows them. @param {UsageRow[]} rows @returns {SessionRow[]} */
export function sessions(rows) {
  return rows
    .filter((row) => row.session)
    .map((row) => ({
      ...{ id: row.session ?? "", agent: row.agent, account: row.account },
      ...{ title: row.title ?? "", project: row.project ?? "", branch: row.branch ?? "" },
      ...{ model: row.model ?? "", input: row.input, output: row.output, cache: cacheShare(row) },
      ...{ side: row.side, total: tokensOf(row), row },
    }));
}

/** The table's columns and what each sorts by. */
export const COLUMNS = /** @type {const} */ ({
  title: "text",
  project: "text",
  model: "text",
  input: "number",
  output: "number",
  cache: "number",
  side: "number",
  total: "number",
});

/** @typedef {keyof typeof COLUMNS} Column */

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

/**
 * The rows sorted by `column`: numbers the largest first, words from A, unless `up` says otherwise.
 * @param {SessionRow[]} rows
 * @param {Column} column
 * @param {boolean} [up]
 */
export function sorted(rows, column, up) {
  const numeric = COLUMNS[column] === "number";
  const rising = up ?? !numeric;
  const sign = rising ? 1 : -1;
  const copy = rows.slice();
  if (numeric) copy.sort((a, b) => sign * (Number(a[column]) - Number(b[column])));
  else copy.sort((a, b) => sign * collator.compare(String(a[column]), String(b[column])));
  return copy;
}

/**
 * Which rows of a list of `count` are in view, with a few more on each side.
 * @param {{ count: number, top: number, height: number, row: number, more?: number }} at
 */
export function inView({ count, top, height, row, more = 4 }) {
  const first = Math.max(0, Math.floor(top / row) - more);
  const last = Math.min(count, Math.ceil((top + height) / row) + more);
  return { first, last };
}
