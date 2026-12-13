/**
 * The way into Eris's feed for the rest of the runtime (ADR 0628): while the feed is mounted, a
 * module holding the desk's store can hand it an item, said by the feed's own rules (the manner,
 * the moment, the gap, the day's limit), and hear what came of it: that she told it, and that the
 * person said no. Habit suggestions use it; so may promises, timers and progress lines.
 */
import type { Store } from "../shell/state";
import type { FeedItem } from "./types";

/** What a source hears of its item. */
export interface ItemHooks {
  /** She said it (aloud or on her card). */
  told?(item: FeedItem): void;
  /** The person answered no to its step. */
  no?(item: FeedItem): void;
}

export interface FeedEntry {
  /** Take an item in; a repeat of its key merges into it. */
  take(item: FeedItem, hooks?: ItemHooks): void;
  /** Take the item with `key` out: what it was about is over. */
  drop(key: string): void;
}

const entries = new WeakMap<Store, FeedEntry>();

/** The feed of the desk with `store`, while it is mounted. */
export const feedEntry = (store: Store): FeedEntry | undefined => entries.get(store);

/** Open the way in (the feed, as it mounts); answers what closes it again. */
export function openFeedEntry(store: Store, entry: FeedEntry): () => void {
  entries.set(store, entry);
  return () => {
    if (entries.get(store) === entry) entries.delete(store);
  };
}
