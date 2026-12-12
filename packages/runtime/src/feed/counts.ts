/**
 * What came of the feed's items (ADR 0629), counted per local day and source: said aloud, shown
 * on her line without her voice, taken (yes), dismissed (no) and quieted. Kept 90 days in the
 * shell storage under `eris-feed-counts`, for the quality page (JV-22); nothing else is kept.
 */
import { dayOf } from "../eris/manner";
import type { FeedSource } from "./types";

export const COUNTS_KEY = "eris-feed-counts";
export type CountKind = "said" | "shown" | "taken" | "dismissed" | "quieted";
const KINDS: readonly CountKind[] = ["said", "shown", "taken", "dismissed", "quieted"];
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;

type Day = Partial<Record<FeedSource, Partial<Record<CountKind, number>>>>;

export interface CountsState {
  /** By local day, YYYY-MM-DD. */
  days: Record<string, Day>;
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

function dayFrom(value: unknown): Day {
  const out: Day = {};
  for (const [source, kinds] of Object.entries(record(value))) {
    const counts: Partial<Record<CountKind, number>> = {};
    for (const kind of KINDS) {
      const n = record(kinds)[kind];
      if (typeof n === "number" && Number.isInteger(n) && n > 0) counts[kind] = n;
    }
    if (Object.keys(counts).length > 0) out[source as FeedSource] = counts;
  }
  return out;
}

export class Counts {
  #days: Record<string, Day>;

  constructor(kept?: unknown) {
    const days = record(record(kept).days);
    this.#days = Object.fromEntries(
      Object.entries(days)
        .filter(([day]) => /^\d{4}-\d{2}-\d{2}$/u.test(day))
        .map(([day, value]) => [day, dayFrom(value)]),
    );
  }

  /** One more `kind` for `source` on the day of `now`. */
  add(source: FeedSource, kind: CountKind, now: number): void {
    const key = dayOf(now);
    const day = this.#days[key] ?? {};
    const counts = day[source] ?? {};
    counts[kind] = (counts[kind] ?? 0) + 1;
    day[source] = counts;
    this.#days[key] = day;
  }

  /** The counts of one day, by source. */
  day(day: string): Day {
    return structuredClone(this.#days[day] ?? {});
  }

  /** Forget the days older than 90. */
  prune(now: number): void {
    const oldest = dayOf(now - KEEP_MS);
    for (const day of Object.keys(this.#days)) if (day <= oldest) delete this.#days[day];
  }

  toJSON(): CountsState {
    return { days: structuredClone(this.#days) };
  }
}
