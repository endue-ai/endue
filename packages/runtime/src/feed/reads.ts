/**
 * Reading the desk's index for Eris (ADR 0625, ADR 0626): events and messages are data:read of that
 * kind, asked of the core once per run of the desk with `perm.request`, why in the person's
 * language; the runtime holds data:read of runs already. The feed and the briefing share one
 * answer per kind, so the person is asked once.
 */
import type { BridgeClient, ItemKind, Language } from "@endue-ai/bridge";
import { feedText } from "./copy";

export type AskedKind = "event" | "message";

export interface Reads {
  /** Whether the person lets Eris read this kind; asked once. */
  allowed(kind: AskedKind): Promise<boolean>;
  /** The items of `kind` the query finds: its first page. */
  query<T>(kind: ItemKind, query: object): Promise<T[]>;
  /**
   * The items of `kind` the query finds, page after page, `most` at most, and whether there were
   * more: what counts or picks from many reads past a page.
   */
  queryMany<T>(kind: ItemKind, query: object, most: number): Promise<{ items: T[]; more: boolean }>;
}

/** The most items one page of `data.query` holds. */
export const PAGE_MOST = 500;

type Core = Pick<BridgeClient, "call">;
const shared = new WeakMap<Core, Reads>();

/** The reads of `core`, one per core. */
export function readsOf(core: Core, lang: () => Language): Reads {
  const kept = shared.get(core);
  if (kept) return kept;
  const asked = new Map<AskedKind, Promise<boolean>>();
  const reads: Reads = {
    allowed: (kind) => {
      let answer = asked.get(kind);
      if (!answer) {
        answer = core
          .call("perm.request", {
            permission: { permission: "data:read", kinds: [kind] },
            reason: feedText(lang(), kind === "event" ? "ask.calendar" : "ask.mail"),
          })
          .then(
            ({ granted }) => granted,
            () => false,
          );
        asked.set(kind, answer);
      }
      return answer;
    },
    query: async <T>(kind: ItemKind, query: object): Promise<T[]> => {
      const page = await core.call("data.query", {
        scope: { permission: "data:read", kinds: [kind] },
        query: { kinds: [kind], ...query },
      });
      return page.items.filter((item) => item.kind === kind) as T[];
    },
    queryMany: async <T>(kind: ItemKind, query: object, most: number) => {
      const items: T[] = [];
      let cursor: string | undefined;
      for (;;) {
        const limit = Math.min(PAGE_MOST, most + 1 - items.length);
        const page = await core.call("data.query", {
          scope: { permission: "data:read", kinds: [kind] },
          query: { kinds: [kind], ...query, limit, ...(cursor ? { cursor } : {}) },
        });
        items.push(...(page.items.filter((item) => item.kind === kind) as T[]));
        cursor = page.cursor;
        if (!cursor || items.length > most || page.items.length === 0) break;
      }
      return { items: items.slice(0, most), more: items.length > most };
    },
  };
  shared.set(core, reads);
  return reads;
}
