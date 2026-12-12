/**
 * Each measure over a window of days, against its target (ADR 0666): a share of two sums, a rate a
 * day or a week of the days that counted, or a percentile of a time. A measure with nothing to
 * measure has no value and is neither met nor missed.
 */
import { MEASURES, type Measure, type MeasureId } from "./names";
import type { Tally } from "./tally";

export type Verdict = "met" | "missed" | "none";

export interface Reading {
  /** The measure's value: a share 0..1, a rate, or ms; undefined when nothing was counted. */
  value?: number;
  /** What it was measured from: the share's sums, the rate's count, the percentile's times. */
  of: number;
  over: number;
  verdict: Verdict;
}

export interface ReportRow {
  id: MeasureId;
  kind: Measure["kind"];
  most?: number;
  least?: number;
  week: Reading;
  month: Reading;
}

export const WEEK = 7;
export const MONTH = 30;

const verdictOf = (measure: Measure, value: number | undefined): Verdict => {
  if (value === undefined) return "none";
  if (measure.most !== undefined && value > measure.most) return "missed";
  if (measure.least !== undefined && value < measure.least) return "missed";
  return "met";
};

/** One measure over `days`. */
export function read(tally: Tally, measure: Measure, days: readonly string[]): Reading {
  let value: number | undefined;
  let of = 0;
  let over = 0;
  if (measure.kind === "share") {
    of = tally.sum(measure.of, days);
    over = tally.sum(measure.over, days);
    value = over > 0 ? of / over : undefined;
  } else if (measure.kind === "percentile") {
    of = tally.times(measure.time, days);
    over = of;
    value = tally.percentile(measure.time, days, measure.p);
  } else {
    of = tally.sum(measure.of, days);
    over = tally.counted(days, measure.days).length;
    const per = measure.kind === "perWeek" ? 7 : 1;
    value = over > 0 ? (of / over) * per : undefined;
  }
  return { value, of, over, verdict: verdictOf(measure, value) };
}

/** Every measure for the last 7 and 30 days up to `days[0]` (`days`: newest first, 30 or more). */
export function report(tally: Tally, days: readonly string[]): ReportRow[] {
  const week = days.slice(0, WEEK);
  const month = days.slice(0, MONTH);
  return MEASURES.map((measure) => ({
    id: measure.id,
    kind: measure.kind,
    ...(measure.most !== undefined ? { most: measure.most } : {}),
    ...(measure.least !== undefined ? { least: measure.least } : {}),
    week: read(tally, measure, week),
    month: read(tally, measure, month),
  }));
}
