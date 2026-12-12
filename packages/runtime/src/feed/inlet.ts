/**
 * What reaches Eris's feed from outside its sources (ADR 0650): a line already told elsewhere, a
 * promise of hers that came due, kept in the feed as told so "what did I miss" lists it and she
 * does not say it twice. One inlet per desk, by its store; the feed opens it once it has read what
 * it kept, and what comes before then is not kept.
 */
import type { FeedItem } from "./types";

type Take = (item: FeedItem) => void;

const inlets = new WeakMap<object, Take>();

export interface Inlet {
  /** Keep `item` in the feed as told. */
  put(item: FeedItem): void;
  /** The feed takes what is put from now on; answers what stops it. */
  open(take: Take): () => void;
}

export function feedInlet(store: object): Inlet {
  return {
    put: (item) => inlets.get(store)?.(item),
    open: (take) => {
      inlets.set(store, take);
      return () => {
        if (inlets.get(store) === take) inlets.delete(store);
      };
    },
  };
}
