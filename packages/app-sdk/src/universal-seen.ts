// What the person has seen in a universal view with `seen` (ADR 0542): the ids of the entries an
// action marked `seen` ran on, kept in the app's own store under the view's id (store.get and
// store.set, which need no permission), so a mark holds across opens and no item is written. When a
// mark is written, the ids no longer in the view's data are dropped.
import type { UniversalData } from "@endue-ai/bridge";
import type { UniversalHost } from "./universal-load";

/** The most marks a view keeps; the oldest go first. */
export const SEEN_MAX = 1000;

/** The store key of a view's marks, or undefined when the view has no id to keep them under. */
export function seenKey(viewId: string | undefined): string | undefined {
  if (!viewId) return undefined;
  const name = viewId.toLowerCase().replace(/[^a-z0-9._-]/g, "-");
  return `seen.${name}`.slice(0, 64);
}

export interface SeenMarks {
  readonly ids: ReadonlySet<string>;
  /** Read the marks kept before. */
  load(): Promise<ReadonlySet<string>>;
  /** Mark `id` seen and keep the marks of the entries `data` still holds. */
  mark(id: string, data: UniversalData | null): Promise<void>;
}

export function seenMarks(host: Pick<UniversalHost, "call">, viewId?: string): SeenMarks {
  const key = seenKey(viewId);
  let ids = new Set<string>();
  return {
    get ids() {
      return ids;
    },
    load: async () => {
      if (!key) return ids;
      const kept = await host.call("store.get", { key });
      const value = kept.value;
      if (Array.isArray(value))
        ids = new Set([...value.filter((id) => typeof id === "string"), ...ids]);
      return ids;
    },
    mark: async (id, data) => {
      const present = data ? new Set(data.entries.map((entry) => String(entry.id ?? ""))) : null;
      const next = new Set([...ids, id].filter((each) => !present || present.has(each)));
      // Marked already and nothing gone: there is nothing to write.
      if (ids.has(id) && next.size === ids.size) return;
      ids = new Set([...next].slice(-SEEN_MAX));
      if (key) await host.call("store.set", { key, value: [...ids] });
    },
  };
}
