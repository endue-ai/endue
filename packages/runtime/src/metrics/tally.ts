/**
 * The counts kept on this computer (ADR 0666): one record per local day, its counts and its times.
 * A time goes into a 50 ms bucket (the last one holds 10 s and over), so a day's times stay small
 * and two days add up; a percentile reads the buckets. Days older than 90 are dropped. `toJSON` is
 * what the shell storage keeps (`eris-metrics`), and a new tally reads it back; what does not fit
 * is left out.
 */
import { type CountName, isCount, isTime, type TimeName } from "./names";

/** The shell storage key the counts are kept under. */
export const METRICS_KEY = "eris-metrics";
/** How many local days are kept, today included. */
export const KEEP_DAYS = 90;
export const BUCKET_MS = 50;
/** The last bucket: 10 s and over. */
export const LAST_BUCKET = 200;
// Whole requests include human waits. Give them five-second buckets up to an hour.
const width = (name: TimeName) => (name === "request-elapsed" ? 5000 : BUCKET_MS);
const last = (name: TimeName) => (name === "request-elapsed" ? 720 : LAST_BUCKET);

export interface DayTally {
  counts: Partial<Record<CountName, number>>;
  /** By time: bucket number (ms / 50, floored) to how many fell in it. */
  ms: Partial<Record<TimeName, Record<string, number>>>;
}

export interface TallyState {
  version: 1;
  /** By local day, YYYY-MM-DD. */
  days: Record<string, DayTally>;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const two = (n: number) => String(n).padStart(2, "0");

/** The local day `ms` falls in, YYYY-MM-DD. */
export function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** The last `n` local days up to the one `now` falls in, newest first. */
export function lastDays(now: number, n: number): string[] {
  const d = new Date(now);
  return Array.from({ length: Math.max(0, n) }, (_, i) =>
    localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - i, 12).getTime()),
  );
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const whole = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

function dayOf(value: unknown): DayTally | undefined {
  const v = record(value);
  const counts: DayTally["counts"] = {};
  for (const [name, n] of Object.entries(record(v.counts)))
    if (isCount(name) && whole(n)) counts[name] = n;
  const ms: DayTally["ms"] = {};
  for (const [name, buckets] of Object.entries(record(v.ms))) {
    if (!isTime(name)) continue;
    const kept: Record<string, number> = {};
    for (const [bucket, n] of Object.entries(record(buckets))) {
      const b = Number(bucket);
      if (Number.isInteger(b) && b >= 0 && b <= last(name) && whole(n)) kept[String(b)] = n;
    }
    if (Object.keys(kept).length) ms[name] = kept;
  }
  return Object.keys(counts).length || Object.keys(ms).length ? { counts, ms } : undefined;
}

/** A stored tally, or an empty one when what was kept is not one. */
export function tallyState(value: unknown): TallyState {
  const days: Record<string, DayTally> = {};
  for (const [day, kept] of Object.entries(record(record(value).days))) {
    const read = DAY.test(day) ? dayOf(kept) : undefined;
    if (read) days[day] = read;
  }
  return { version: 1, days };
}

export class Tally {
  #state: TallyState;

  constructor(kept?: unknown) {
    this.#state = tallyState(kept);
  }

  #day(day: string): DayTally {
    this.#state.days[day] ??= { counts: {}, ms: {} };
    return this.#state.days[day];
  }

  /** `n` more of `name` on `day`. */
  count(name: CountName, day: string, n = 1): void {
    if (!whole(n)) return;
    const counts = this.#day(day).counts;
    counts[name] = (counts[name] ?? 0) + n;
  }

  /** One time of `name`, in ms, on `day`. */
  time(name: TimeName, day: string, ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    const bucket = String(Math.min(last(name), Math.floor(ms / width(name))));
    const kept = this.#day(day);
    const buckets = kept.ms[name] ?? {};
    buckets[bucket] = (buckets[bucket] ?? 0) + 1;
    kept.ms[name] = buckets;
  }

  /** Drop the days older than the last `KEEP_DAYS` up to `now`'s. */
  prune(now: number): void {
    const oldest = lastDays(now, KEEP_DAYS).at(-1) ?? "";
    for (const day of Object.keys(this.#state.days)) if (day < oldest) delete this.#state.days[day];
  }

  /** The days among `days` that counted anything (or any of `names`). */
  counted(days: readonly string[], names?: readonly CountName[]): string[] {
    return days.filter((day) => {
      const kept = this.#state.days[day];
      if (!kept) return false;
      if (!names) return true;
      return names.some((name) => (kept.counts[name] ?? 0) > 0);
    });
  }

  /** The sum of `names` over `days`. */
  sum(names: readonly CountName[], days: readonly string[]): number {
    let total = 0;
    for (const day of days)
      for (const name of names) total += this.#state.days[day]?.counts[name] ?? 0;
    return total;
  }

  /** How many times of `name` fell in `days`. */
  times(name: TimeName, days: readonly string[]): number {
    return Object.values(this.#buckets(name, days)).reduce((a, b) => a + b, 0);
  }

  /** The `p`th percentile of `name` over `days`, in ms (its bucket's middle); undefined with none. */
  percentile(name: TimeName, days: readonly string[], p: number): number | undefined {
    const buckets = this.#buckets(name, days);
    const total = Object.values(buckets).reduce((a, b) => a + b, 0);
    if (total === 0) return undefined;
    const rank = Math.max(1, Math.ceil((Math.min(100, Math.max(0, p)) / 100) * total));
    let seen = 0;
    for (const bucket of Object.keys(buckets)
      .map(Number)
      .sort((a, b) => a - b)) {
      seen += buckets[bucket] ?? 0;
      if (seen >= rank) return (bucket + 0.5) * width(name);
    }
    return last(name) * width(name);
  }

  #buckets(name: TimeName, days: readonly string[]): Record<number, number> {
    const all: Record<number, number> = {};
    for (const day of days)
      for (const [bucket, n] of Object.entries(this.#state.days[day]?.ms[name] ?? {}))
        all[Number(bucket)] = (all[Number(bucket)] ?? 0) + n;
    return all;
  }

  /** Whether nothing is kept. */
  empty(): boolean {
    return Object.keys(this.#state.days).length === 0;
  }

  /** Forget every day. */
  clear(): void {
    this.#state = { version: 1, days: {} };
  }

  toJSON(): TallyState {
    return structuredClone(this.#state);
  }
}
