/**
 * `search.replace` from an app with several windows (ADR 0212). The core keeps one set of search
 * documents per app, and each window publishes what it holds (Notes its open notes), so one
 * window's set would drop the others'. The runtime keeps each window's last set and sends the core
 * all of them, the last published last; a window that closes while another stays takes its own away.
 * An app with one window publishes as it always did.
 */
import type { BridgeClient, BridgeRequest, SearchDocument } from "@endue-ai/bridge";
import { type AppInstances, appOf } from "./instances";

/** The most documents the core takes from one app. */
const MOST = 500;

/** Documents the core could take: a set it would refuse is sent as it came, and kept by no one. */
const documentsOf = (request: BridgeRequest): SearchDocument[] | undefined => {
  if (request.method !== "search.replace") return undefined;
  const { documents } = (request.params ?? {}) as { documents?: unknown };
  const fine = (d: unknown) => typeof (d as SearchDocument | null)?.id === "string";
  return Array.isArray(documents) && documents.every(fine) ? documents : undefined;
};

export class WindowSearch {
  /** Each window's last published documents, oldest first. */
  readonly #sets = new Map<string, SearchDocument[]>();
  readonly #windows: Pick<AppInstances, "of">;
  readonly #mounted: Pick<ReadonlyMap<string, unknown>, "has">;

  /** `windows` are the open windows and `mounted` the apps on, as `AppHost` keeps them. */
  constructor(
    windows: Pick<AppInstances, "of">,
    mounted: Pick<ReadonlyMap<string, unknown>, "has">,
  ) {
    this.#windows = windows;
    this.#mounted = mounted;
  }

  /**
   * What window `key` sends for `request`, as its app: a `search.replace` carries every window's
   * documents.
   */
  call(key: string, request: BridgeRequest): [BridgeRequest, string] {
    const app = appOf(key);
    const documents = documentsOf(request);
    if (!documents) return [request, app];
    this.#sets.delete(key);
    this.#sets.set(key, documents);
    if (![...this.#sets.keys()].some((k) => k !== key && appOf(k) === app)) return [request, app];
    return [{ ...request, params: { documents: this.#all(app) } } as BridgeRequest, app];
  }

  /** Window `key` closed: while another window of its app stays, the core drops its documents. */
  closed(key: string, bridge: Pick<BridgeClient, "call">): void {
    if (!this.#sets.delete(key)) return;
    const app = appOf(key);
    // An app turning off keeps its last documents in the core, as one window always did.
    if (!this.#mounted.has(app) || this.#windows.of(app).length === 0) {
      for (const k of [...this.#sets.keys()]) if (appOf(k) === app) this.#sets.delete(k);
      return;
    }
    const documents = this.#all(app);
    void bridge.call("search.replace", { documents }, { caller: app }).catch(() => {});
  }

  /** Every window's documents, one per id (the last published wins), at most the core's limit. */
  #all(app: string): SearchDocument[] {
    const byId = new Map<string, SearchDocument>();
    for (const [key, documents] of this.#sets) {
      if (appOf(key) !== app) continue;
      for (const document of documents) {
        byId.delete(document.id);
        byId.set(document.id, document);
      }
    }
    return [...byId.values()].slice(-MOST);
  }
}
