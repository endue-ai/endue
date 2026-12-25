// The apps of one desk of the town (`town-test.ts`), for tests of apps used together (ADR 0964): a
// stand-in for the core's app.* calls and the app host, with the real tap on what pages save, and
// pages that behave as `page-together.ts` has them: they load, save what they were made with when
// told to, draw what they are handed and say so. Not a test file itself.
import type {
  AppInfo,
  AppManifest,
  AppSaveFile,
  BridgeEvent,
  BridgeRequest,
  BridgeResponse,
} from "@endue-ai/bridge";
import type { SharedMessage } from "../apps-shared";
import { AppStores } from "../apps-stores";
import { appOf, readMake } from "../eris-make/model";

export interface Item {
  text: string;
  done?: boolean;
}

interface Kept {
  manifest: AppManifest;
  files: AppSaveFile[];
  temporary?: boolean;
  revision: number;
}

/** A window with the page of a shopping list. */
export class Page {
  items: Item[] = [];
  /** Who uses it, over the page. */
  line = "";
  /** What was lit last, and whose change it was. */
  lit: { texts: string[]; by?: string } = { texts: [] };
  /** It is busy (letters are being put together): what it is handed waits. */
  busy = false;
  readonly #waiting: SharedMessage[] = [];

  constructor(
    readonly window: string,
    readonly first: Item[],
    readonly desk: Apps,
  ) {}

  save(items: Item[]): void {
    this.items = items;
    this.desk.saved(this.window, items);
  }

  add(text: string): void {
    this.save([...this.items, { text }]);
  }

  tick(text: string): void {
    this.save(this.items.map((item) => (item.text === text ? { ...item, done: true } : item)));
  }

  take(text: string): void {
    this.save(this.items.filter((item) => item.text !== text));
  }

  hear(message: SharedMessage): void {
    if (message.type === "desk:together") this.line = String(message.line);
    if (message.type === "desk:keep" && !this.desk.has(this.window)) this.save(this.first);
    if (message.type !== "desk:stored") return;
    if (this.busy) return void this.#waiting.push(message);
    const { value, touched, by, n } = message as unknown as {
      value: Item[];
      touched: number[];
      by?: string;
      n: number;
    };
    this.items = value;
    this.lit = { texts: touched.map((at) => value[at]?.text ?? ""), ...(by ? { by } : {}) };
    this.desk.stores.message(this.window, { type: "desk:seen", n });
  }

  /** The letters are done. */
  free(): void {
    this.busy = false;
    for (const message of this.#waiting.splice(0)) this.hear(message);
  }
}

export class Apps {
  readonly held = new Map<string, Kept>();
  /** What each app keeps under "items". */
  readonly data = new Map<string, Item[]>();
  readonly pages = new Map<string, Page>();
  readonly stores: AppStores;
  readonly #first = new Map<string, Item[]>();
  readonly #shared = new Map<string, Map<string, SharedMessage>>();
  readonly #emit: (event: BridgeEvent) => void;
  readonly #fails: Set<string>;

  constructor(emit: (event: BridgeEvent) => void, fails: Set<string>) {
    this.#emit = emit;
    this.#fails = fails;
    this.stores = new AppStores({
      bridge: {
        forward: async (request: BridgeRequest, app: string) => {
          const { id, method, params } = request as unknown as {
            id: number;
            method: string;
            params: { value?: Item[] };
          };
          if (this.#fails.has(method))
            return { id, ok: false, error: { code: "internal", message: "no" } } as never;
          if (method === "store.set") this.data.set(app, structuredClone(params.value ?? []));
          return { id, ok: true, result: this.#result(app, method) } as unknown as BridgeResponse;
        },
      },
      post: (window, message) => this.pages.get(window)?.hear(structuredClone(message)),
      share: (message, app, drop) => {
        const kept = this.#shared.get(app) ?? new Map<string, SharedMessage>();
        this.#shared.set(app, kept);
        if (drop) kept.delete(message.type);
        else kept.set(message.type, message);
        for (const page of this.#of(app)) page.hear(message);
      },
    });
  }

  /** Eris made a list called `name` with `items` in it; answers its id. */
  make(name: string, items: Item[], more: Partial<AppManifest> = {}, id = "local.list"): string {
    const made = readMake({ name, template: "checklist", data: { items } });
    const { manifest, files } = appOf(made, id, "ko", { width: 480, height: 560, icon: "tasks" });
    this.#first.set(id, items);
    this.#save(id, { manifest: { ...manifest, ...more }, files });
    this.open(id);
    return id;
  }

  /** The page of `app` in its first window. */
  page(app: string): Page {
    const [page] = this.#of(app);
    if (!page) throw new Error(`${app} has no window`);
    return page;
  }

  /** The app a friend shared, by its page. */
  shared(): Page {
    const id = [...this.held.keys()].find((app) => app.startsWith("local.shared-"));
    return this.page(id ?? "local.shared-");
  }

  open(app: string, window = app): Page {
    if (!this.held.has(app)) throw new Error(`${app} is not there`);
    const known = this.pages.get(window);
    if (known) return known;
    const page = new Page(window, this.#first.get(app) ?? [], this);
    this.pages.set(window, page);
    for (const message of this.#shared.get(app)?.values() ?? []) page.hear(message);
    const request = { id: 1, method: "store.get", params: { key: "items" } } as BridgeRequest;
    const answer = { id: 1, ok: true, result: this.#result(app, "store.get") } as BridgeResponse;
    const { result } = this.stores.after(window, request, answer) as unknown as {
      result: { value?: Item[] };
    };
    page.items = result.value ?? page.first;
    return page;
  }

  has(window: string): boolean {
    return this.data.has(window.split("#")[0] ?? window);
  }

  saved(window: string, value: Item[]): void {
    const request = { id: 1, method: "store.set", params: { key: "items", value } };
    const { params } = this.stores.before(window, request as BridgeRequest) as unknown as {
      params: { value: Item[] };
    };
    this.data.set(window.split("#")[0] ?? window, structuredClone(params.value));
  }

  /** The core's answer to an app.* call; undefined for another. */
  call(method: string, params: Record<string, unknown>): unknown {
    const id = params.app as string;
    const app = this.held.get(id);
    switch (method) {
      case "app.list":
        return { apps: [...this.held.keys()].map((one) => this.#info(one)) };
      case "app.source": {
        if (!app) throw new Error("not_found");
        return { app: id, version: app.manifest.version, versions: [], ...structuredClone(app) };
      }
      case "app.save": {
        const { manifest, files, temporary } = params as unknown as Kept;
        this.#save(manifest.id, { manifest, files, ...(temporary ? { temporary } : {}) });
        return { app: this.#info(manifest.id) };
      }
      case "app.remove": {
        if (!this.held.delete(id)) throw new Error("not_found");
        this.data.delete(id);
        for (const page of this.#of(id)) this.pages.delete(page.window);
        this.#changed(id, "removed", 0);
        return {};
      }
      default:
        return undefined;
    }
  }

  /** The desk ends: its windows open again with it. */
  restart(): void {
    const windows = [...this.pages.keys()];
    this.pages.clear();
    this.#shared.clear();
    for (const window of windows) this.open(window.split("#")[0] ?? window, window);
  }

  #of(app: string): Page[] {
    return [...this.pages.values()].filter(({ window }) => window.split("#")[0] === app);
  }

  #result(app: string, method: string) {
    const value = this.data.get(app);
    return method === "store.get" && value ? { value: structuredClone(value) } : {};
  }

  #info(id: string): AppInfo {
    const { manifest, revision, temporary } = this.held.get(id) as Kept;
    const more = temporary ? { temporary } : {};
    return { id, status: "ready", enabled: true, builtIn: false, revision, manifest, ...more };
  }

  #save(id: string, app: Omit<Kept, "revision">): void {
    const before = this.held.get(id);
    const revision = (before?.revision ?? 0) + 1;
    this.held.set(id, { ...app, revision });
    if (before) for (const { window } of this.#of(id)) this.#again(id, window);
    this.#changed(id, before ? "updated" : "installed", revision);
  }

  /** Its page is loaded again. */
  #again(app: string, window: string): void {
    this.pages.delete(window);
    this.open(app, window);
  }

  #changed(app: string, change: "installed" | "updated" | "removed", revision: number): void {
    this.#emit({ event: "app.changed", data: { app, change, revision } });
  }
}
