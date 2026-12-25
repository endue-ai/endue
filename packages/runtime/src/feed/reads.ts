/**
 * Reading the desk's index for Eris (ADR 0625, ADR 0626): events and messages are data:read of that
 * kind, asked of the core once per run of the desk with `perm.request`, why in the person's
 * language; the runtime holds data:read of runs already. The feed and the briefing share one
 * answer per kind, so the person is asked once.
 */
import type { BridgeClient, ItemKind, Language } from "@endue-ai/bridge";
import { partKey } from "../briefing/settings";
import type { ShellCtx } from "../shell/context";
import { feedText } from "./copy";
import { sourceKey } from "./settings";

export type AskedKind = "event" | "message";

export interface Reads {
  /** Whether the person lets Eris read this kind; asked once. */
  allowed(kind: AskedKind): Promise<boolean>;
  /** Whether the person said no to this kind; false while nobody answered or the question failed. */
  refused(kind: AskedKind): boolean;
  /** Forget the person's no: `allowed` asks once more, as they want it now. */
  askAgain(kind: AskedKind): void;
  /**
   * Hear each time the core is asked for a kind, which is a question to the person unless the
   * desk holds that read already. What else the desk has to ask of them (the briefing's weather)
   * asks at the same moment, so that the questions come on one sheet and not one after another
   * (ADR 0998). Answers what stops it.
   */
  asking(listener: (kind: AskedKind) => void): () => void;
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
type Switches = Pick<ShellCtx["runtime"]["settings"], "get" | "set">;

/** What reads each kind, switched in Settings: the question names both, so its answer is for both. */
export const READERS: Record<AskedKind, readonly string[]> = {
  event: [sourceKey("calendar"), partKey("schedule")],
  message: [sourceKey("mail"), partKey("mail")],
};

/**
 * Whether the person lets Eris read `kind`. Their no turns off what reads it, in the feed and in
 * the briefing: no later start of the desk asks again, and Settings shows why nothing is told.
 */
export async function allowedFor(
  reads: Reads,
  kind: AskedKind,
  settings: Switches,
): Promise<boolean> {
  if (await reads.allowed(kind)) return true;
  if (reads.refused(kind))
    for (const key of READERS[kind])
      if (settings.get<unknown>(key) !== false) settings.set(key, false);
  return false;
}

const shared = new WeakMap<Core, Reads>();

/** The reads of `core`, one per core. */
export function readsOf(core: Core, lang: () => Language): Reads {
  const kept = shared.get(core);
  if (kept) return kept;
  const asked = new Map<AskedKind, Promise<boolean>>();
  const refused = new Set<AskedKind>();
  /** The kinds the person wants after a no: the core forgets its refusal too (ADR 0335). */
  const again = new Set<AskedKind>();
  const asking = new Set<(kind: AskedKind) => void>();
  const reads: Reads = {
    allowed: (kind) => {
      let answer = asked.get(kind);
      if (!answer) {
        for (const listener of [...asking]) listener(kind);
        answer = core
          .call("perm.request", {
            permission: { permission: "data:read", kinds: [kind] },
            reason: feedText(lang(), kind === "event" ? "ask.calendar" : "ask.mail"),
            ...(again.delete(kind) ? { again: true } : {}),
          })
          .then(
            ({ granted }) => {
              if (!granted) refused.add(kind);
              return granted;
            },
            () => false,
          );
        asked.set(kind, answer);
      }
      return answer;
    },
    refused: (kind) => refused.has(kind),
    askAgain: (kind) => {
      if (!refused.delete(kind)) return;
      asked.delete(kind);
      again.add(kind);
    },
    asking: (listener) => {
      asking.add(listener);
      return () => asking.delete(listener);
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
