/**
 * Eris's feed (ADR 0625): the items that may matter now, kept on this computer. A repeat merges into
 * the item with its key; an item she has told is not told again unless it comes back more
 * important; a dismissed key stays quiet until its item would have ended; a snoozed one comes back
 * once its time is up. She says at most `limit` lines first a local day. `toJSON` is what the shell
 * storage keeps (`eris-feed`), and a new feed reads it back.
 */
import { dayOf } from "../eris/manner";
import { above, byWeight, DAY_MS, type FeedItem, type Importance } from "./types";

/** The most items kept; the least important and oldest go first. */
export const MAX_ITEMS = 50;

/** What the shell storage keeps. */
export interface FeedState {
  items: FeedItem[];
  /** A dismissed key, and when it may come back. */
  dismissed: Record<string, number>;
  /** A snoozed key, and when it is due again. */
  snoozed: Record<string, number>;
  /** What each told key was told at. */
  told: Record<string, Importance>;
  /** The local day `spoken` counts, YYYY-MM-DD. */
  day: string;
  /** The lines she said first that day. */
  spoken: number;
}

const endOf = (item: FeedItem): number => item.until ?? item.at + DAY_MS;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

const numbers = (value: unknown): Record<string, number> =>
  Object.fromEntries(
    Object.entries(record(value)).filter(([, v]) => typeof v === "number"),
  ) as Record<string, number>;

const isItem = (value: unknown): value is FeedItem => {
  const v = record(value);
  return typeof v.key === "string" && typeof v.line === "string" && typeof v.at === "number";
};

/** A stored feed, or an empty one when what was kept is not one. */
export function feedState(value: unknown): FeedState {
  const v = record(value);
  return {
    items: Array.isArray(v.items) ? v.items.filter(isItem) : [],
    dismissed: numbers(v.dismissed),
    snoozed: numbers(v.snoozed),
    told: record(v.told) as Record<string, Importance>,
    day: typeof v.day === "string" ? v.day : "",
    spoken: typeof v.spoken === "number" ? v.spoken : 0,
  };
}

export class Feed {
  #state: FeedState;
  readonly #listeners = new Set<() => void>();

  constructor(kept?: unknown) {
    this.#state = feedState(kept);
  }

  /**
   * Take an item in: `new`, `merged` into the one with its key (it takes the new words and time),
   * or `quiet` when its key was dismissed and has not ended.
   */
  add(item: FeedItem): "new" | "merged" | "quiet" {
    const quietUntil = this.#state.dismissed[item.key];
    if (quietUntil !== undefined && quietUntil > item.at) return "quiet";
    const had = this.#state.items.some((i) => i.key === item.key);
    const items = this.#state.items.filter((i) => i.key !== item.key);
    this.#state.items = [...items, item].sort(byWeight).slice(0, MAX_ITEMS);
    this.#changed();
    return had ? "merged" : "new";
  }

  /** Take the item with `key` out: what it was about is over (a battery that charges again). */
  remove(key: string): void {
    if (!this.#state.items.some((i) => i.key === key)) return;
    this.#state.items = this.#state.items.filter((i) => i.key !== key);
    delete this.#state.told[key];
    this.#changed();
  }

  /** The person said no: quiet until the item would have ended. */
  dismiss(key: string, now: number): void {
    const item = this.#state.items.find((i) => i.key === key);
    this.#state.dismissed[key] = item ? Math.max(endOf(item), now) : now + DAY_MS;
    this.#state.items = this.#state.items.filter((i) => i.key !== key);
    this.#changed();
  }

  /** The person said later: due again after `ms`, told once more then. */
  snooze(key: string, now: number, ms: number): void {
    this.#state.snoozed[key] = now + ms;
    delete this.#state.told[key];
    this.#changed();
  }

  /** She told it, at its importance. */
  told(item: FeedItem): void {
    this.#state.told[item.key] = item.importance;
    this.#changed();
  }

  /** The items in force at `now`, the most important first. */
  list(now: number): FeedItem[] {
    return this.#state.items.filter((i) => endOf(i) > now).sort(byWeight);
  }

  /** What she has not told yet (or that came back more important), and is not snoozed. */
  due(now: number): FeedItem[] {
    return this.list(now).filter((i) => {
      const told = this.#state.told[i.key];
      if (told !== undefined && !above(i.importance, told)) return false;
      return (this.#state.snoozed[i.key] ?? 0) <= now;
    });
  }

  /** Whether she may still say a line first today. */
  maySpeak(now: number, limit: number): boolean {
    const spoken = this.#state.day === dayOf(now) ? this.#state.spoken : 0;
    return spoken < limit;
  }

  /** She said a line first. */
  spoke(now: number): void {
    const day = dayOf(now);
    this.#state.spoken = this.#state.day === day ? this.#state.spoken + 1 : 1;
    this.#state.day = day;
    this.#changed();
  }

  /** Forget what ended: items, quiet keys and snoozes past their time. */
  prune(now: number): void {
    const before = JSON.stringify(this.#state);
    const live = (until: number) => until > now;
    this.#state.items = this.#state.items.filter((i) => live(endOf(i)));
    const keys = new Set(this.#state.items.map((i) => i.key));
    this.#state.dismissed = Object.fromEntries(
      Object.entries(this.#state.dismissed).filter(([, until]) => live(until)),
    );
    this.#state.snoozed = Object.fromEntries(
      Object.entries(this.#state.snoozed).filter(([key]) => keys.has(key)),
    );
    this.#state.told = Object.fromEntries(
      Object.entries(this.#state.told).filter(([key]) => keys.has(key)),
    );
    if (JSON.stringify(this.#state) !== before) this.#changed();
  }

  toJSON(): FeedState {
    return structuredClone(this.#state);
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #changed(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}
