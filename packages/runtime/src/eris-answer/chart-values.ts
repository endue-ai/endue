/**
 * A chart of her answer as values (ADR 0887): its entries in the order and under the names the
 * chart draws them, the same values as a table, and the x position the person picked. Formulas
 * are worked out over the answer's values first (ADR 0889). Pure.
 */
import type { Picked } from "./answers";
import type { Block, Cell, Chart } from "./blocks";
import type { Env } from "./formula";
import { type SolidEntry, solidChart } from "./resolve";

type Table = Extract<Block, { type: "table" }>;

export const isPicked = (value: unknown): value is Picked =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  typeof (value as Picked).at === "number" &&
  typeof (value as Picked).words === "string";

const timeOf = (entry: SolidEntry) => (entry.start ? Date.parse(entry.start) : Number.NaN);

/**
 * A chart's entries as the chart reads them, over `env`: in time order and named by their time
 * when every one has a start; a series per group when two or more groups each name their x.
 */
export function chartRows(block: Chart, locale: string, env: Env = {}) {
  const solid = solidChart(block, env).entries;
  const timed = solid.length > 0 && solid.every((entry) => !Number.isNaN(timeOf(entry)));
  const entries = timed ? [...solid].sort((a, b) => timeOf(a) - timeOf(b)) : solid;
  const when = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const x = (entry: SolidEntry) => (timed ? when.format(timeOf(entry)) : (entry.title ?? ""));
  const groups = [...new Set(entries.map((entry) => entry.group ?? ""))];
  const series = groups.length > 1 && groups.every(Boolean) && entries.every((e) => x(e) !== "");
  return { entries, x, groups: series ? groups : [] };
}

/**
 * The x position the chart is about (`highlight`), from 0 in the order it draws them; undefined
 * where no entry has that x (her words still coming, or a name of none).
 */
export function litAt(block: Chart, locale: string, env: Env = {}): number | undefined {
  const { highlight, each } = block;
  if (!highlight) return undefined;
  const { entries, x, groups } = chartRows(block, locale, env);
  const moment = Date.parse(highlight);
  const named = (entry: SolidEntry) =>
    x(entry) === highlight ||
    (entry.start !== undefined && (entry.start === highlight || timeOf(entry) === moment)) ||
    (each !== undefined && entry.title === `${highlight}${each.unit ?? ""}`);
  const at = entries.findIndex(named);
  const found = entries[at];
  if (!found) return undefined;
  // A few series share their positions: the first entry of each x is one.
  return groups.length ? [...new Set(entries.map(x))].indexOf(x(found)) : at;
}

/** The chart's values as a table: an x and its value per row, or a column per series. */
export function chartTable(block: Chart, value: string, locale: string, env: Env = {}): Table {
  const { entries, x, groups } = chartRows(block, locale, env);
  if (groups.length === 0) {
    const head = block.unit ? `${value} (${block.unit})` : value;
    const rows = entries.map((entry): Cell[] => [x(entry) || (entry.group ?? ""), entry.value]);
    return { type: "table", columns: ["", head], rows };
  }
  const xs = [...new Set(entries.map(x))];
  // A group's later value at the same x takes its place, as on the chart.
  const at = new Map(entries.map((entry) => [`${entry.group}\n${x(entry)}`, entry.value]));
  const rows = xs.map((name): Cell[] => [
    name,
    ...groups.map((group) => at.get(`${group}\n${name}`) ?? null),
  ]);
  return { type: "table", columns: ["", ...groups], rows };
}
