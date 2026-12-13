// A chart of a few series (ADR 0637): values under two or more groups, each row with an x of its own
// (a start, else a title), draw a series per group over the x positions they share. Rows named only
// by their group stay one series, as before. Pure.
import type { UniversalRow } from "./rows";

/** At most this many series are drawn (the theme's chart-1 to chart-5); the legend counts the rest. */
export const MAX_SERIES = 5;

export interface ChartSeries {
  /** The group's name. */
  name: string;
  /** One value per category, null where the group has none. */
  values: Array<number | null>;
}

export interface SeriesModel {
  /** The x positions, in first-seen order, or time order when every row has a start. */
  categories: string[];
  series: ChartSeries[];
  /** Groups past the fifth, not drawn. */
  more: number;
}

/**
 * The series of rows that all have a value, or null when they are one series. `when` names a
 * timed x (milliseconds). A group's later row at the same x takes its place.
 */
export function seriesOf(valued: UniversalRow[], when: (at: number) => string): SeriesModel | null {
  if (valued.some((row) => !row.group)) return null;
  const groups = [...new Set(valued.map((row) => row.group))];
  if (groups.length < 2) return null;
  const timed = valued.every((row) => row.start !== undefined);
  if (!timed && valued.some((row) => !row.title)) return null;
  const xOf = (row: UniversalRow) => (timed ? String(row.start) : row.title);
  const ordered = timed ? [...valued].sort((a, b) => (a.start ?? 0) - (b.start ?? 0)) : valued;
  const xs = [...new Set(ordered.map(xOf))];
  const at = new Map(xs.map((x, i) => [x, i]));
  const shown = groups.slice(0, MAX_SERIES);
  const series = shown.map((name) => ({ name, values: xs.map((): number | null => null) }));
  const byName = new Map(series.map((s) => [s.name, s]));
  for (const row of ordered) {
    const index = at.get(xOf(row));
    const line = byName.get(row.group);
    if (line && index !== undefined) line.values[index] = row.value ?? null;
  }
  return {
    categories: timed ? xs.map((x) => when(Number(x))) : xs,
    series,
    more: groups.length - shown.length,
  };
}
