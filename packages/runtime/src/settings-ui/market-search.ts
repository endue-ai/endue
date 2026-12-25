/**
 * Settings › Market's search by what an app can do (ADR 0916). The core's market.search ranks what
 * the field holds, by an entry's words and its commands' words in every language it has; the list
 * shows that order and, under an app, the commands its words met. Until the core answers for what
 * the field holds, and when it cannot, the letters of an entry's name, publisher, description or id
 * filter as before. An answer for an older query is dropped.
 */
import type { BridgeClient, MarketListing } from "@endue-ai/bridge";
import type { SettingsLanguage } from "./copy";

const SCOPE = { permission: "app:manage" } as const;

/** The entries to show, the best first, and the commands each one's words met, by id. */
export interface Shown {
  shown: MarketListing[];
  does: Map<string, string[]>;
}

interface Ranked {
  query: string;
  order: Map<string, number>;
  does: Map<string, string[]>;
}

/** Whether the letters of `wanted` (lowercased) are in the entry's name, publisher, description or id. */
function byLetters({ entry }: MarketListing, wanted: string): boolean {
  return [entry.name, entry.publisher, entry.description ?? "", entry.id].some((v) =>
    v.toLowerCase().includes(wanted),
  );
}

export function marketSearch(bridge: BridgeClient, language: SettingsLanguage, draw: () => void) {
  /** What was asked last, and the core's answer for the query it answered. */
  let asked = "";
  let ranked: Ranked | undefined;
  return {
    /** Ask the core to rank what the field holds; draws when its answer is for what was asked last. */
    ask(text: string): void {
      const query = text.trim();
      asked = query;
      if (!query) return;
      bridge.call("market.search", { query, language, scope: SCOPE }).then(
        ({ entries }) => {
          if (asked !== query) return;
          const ids = entries.map((found) => found.listing.entry.id);
          ranked = {
            query,
            order: new Map(ids.map((id, n) => [id, n])),
            does: new Map(entries.map((found) => [found.listing.entry.id, found.does])),
          };
          draw();
        },
        () => {},
      );
    },
    /** What to show of `entries` for `text`, `keep` saying which stays whatever was asked. */
    shown(
      entries: MarketListing[],
      text: string,
      keep: (listing: MarketListing) => boolean,
    ): Shown {
      const query = text.trim();
      if (ranked?.query === query) {
        const { order, does } = ranked;
        const place = (l: MarketListing) => order.get(l.entry.id) ?? Number.MAX_SAFE_INTEGER;
        const met = entries.filter((l) => order.has(l.entry.id) || keep(l));
        return { shown: met.sort((a, b) => place(a) - place(b)), does };
      }
      const wanted = query.toLowerCase();
      return { shown: entries.filter((l) => keep(l) || byLetters(l, wanted)), does: new Map() };
    },
  };
}
