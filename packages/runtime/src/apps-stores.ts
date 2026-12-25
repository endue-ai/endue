/**
 * What the pages of an app save and read, where it is kept together with another computer's (ADR
 * 0964). The app host shows every `store.set` and `store.get` of an app's windows here: a tapped
 * app's is answered with what its tap says in its place, and the page tells which of the states it
 * was handed it has by `{ type: "desk:seen", n }`, as it tells `desk:check` (`apps-checks.ts`). For
 * apps made on this computer (`local.`) it also remembers what their pages have saved and read, by
 * key and window: a store does not say which keys it has, and somebody may join while a page is
 * open. The runtime writes and reads such an app's store here too, as that app.
 */
import type { BridgeClient, BridgeRequest, BridgeResponse } from "@endue-ai/bridge";
import type { SharedMessage } from "./apps-shared";
import { appOf } from "./instances";

export interface StoreTap {
  /** A page in `window` saves `value`: what is written in its place. */
  set(window: string, key: string, value: unknown): unknown;
  /** A page in `window` reads `value`: what it gets in its place. */
  got(window: string, key: string, value: unknown): unknown;
  /** The page in `window` has the state it was handed as number `n`. */
  seen(window: string, n: number): void;
}

/** What the app host lends: the core, a window's page, and all pages of an app, later ones too. */
export interface StoresHost {
  bridge: Pick<BridgeClient, "forward">;
  post(window: string, message: SharedMessage): void;
  share(message: SharedMessage, app: string, drop: boolean): void;
}

/** What the pages of an app used since the desk started. */
export interface Used {
  values: Record<string, unknown>;
  /** The keys the page in each window has, by window. */
  pages: ReadonlyMap<string, ReadonlySet<string>>;
}

/** Keys remembered of one app. */
const KEYS_MOST = 64;

export class AppStores {
  readonly #host: StoresHost;
  readonly #taps = new Map<string, StoreTap>();
  readonly #used = new Map<
    string,
    { values: Map<string, unknown>; pages: Map<string, Set<string>> }
  >();
  #number = 0;

  constructor(host: StoresHost) {
    this.#host = host;
  }

  /** `tap` hears what the pages of `app` save and read, until the function it returns is called. */
  tap(app: string, tap: StoreTap): () => void {
    this.#taps.set(app, tap);
    return () => {
      if (this.#taps.get(app) === tap) this.#taps.delete(app);
    };
  }

  /** What the pages of `app` used, an app made on this computer. */
  used(app: string): Used {
    const { values = [], pages = new Map() } = this.#used.get(app) ?? {};
    return { values: Object.fromEntries(values), pages };
  }

  /** What `app` keeps under `key`. */
  async read(app: string, key: string): Promise<unknown> {
    const result = await this.#call(app, "store.get", { key });
    return (result as { value?: unknown }).value;
  }

  async write(app: string, key: string, value: unknown): Promise<void> {
    await this.#call(app, "store.set", { key, value });
  }

  /** Tell the page in `window`. */
  post(window: string, message: SharedMessage): void {
    this.#host.post(window, message);
  }

  /** Tell every page of `app`, and each that opens later; with `drop` only those there are. */
  share(app: string, message: SharedMessage, drop = false): void {
    this.#host.share(message, app, drop);
  }

  /** The call a page in `window` makes, as it goes to the core. */
  before(window: string, request: BridgeRequest): BridgeRequest {
    if (request.method !== "store.set") return request;
    const { key, value } = request.params;
    const tap = this.#taps.get(appOf(window));
    this.#use(window, key, value);
    return tap ? { ...request, params: { key, value: tap.set(window, key, value) } } : request;
  }

  /** What the core answered it, as the page gets it. */
  after(window: string, request: BridgeRequest, response: BridgeResponse): BridgeResponse {
    if (request.method !== "store.get" || !response.ok) return response;
    const { key } = request.params;
    const { value } = response.result as { value?: unknown };
    const tap = this.#taps.get(appOf(window));
    this.#use(window, key, value);
    if (!tap) return response;
    const got = tap.got(window, key, value);
    return { ...response, result: got === undefined ? {} : { value: got } } as BridgeResponse;
  }

  /** True when `message`, from the page in `window`, was that it has a state it was handed. */
  message(window: string, message: unknown): boolean {
    const { type, n } = (message ?? {}) as { type?: unknown; n?: unknown };
    if (type !== "desk:seen") return false;
    if (typeof n === "number") this.#taps.get(appOf(window))?.seen(window, n);
    return true;
  }

  #use(window: string, key: string, value: unknown): void {
    const app = appOf(window);
    if (!app.startsWith("local.")) return;
    const { values, pages } = this.#used.get(app) ?? { values: new Map(), pages: new Map() };
    this.#used.set(app, { values, pages });
    if (!values.has(key) && values.size >= KEYS_MOST) return;
    values.set(key, value);
    pages.set(window, (pages.get(window) ?? new Set()).add(key));
  }

  async #call(app: string, method: "store.get" | "store.set", params: object): Promise<unknown> {
    this.#number += 1;
    const request = { id: this.#number, method, params } as BridgeRequest;
    const response = await this.#host.bridge.forward(request, app);
    if (!response.ok) throw new Error(response.error.message);
    return response.result;
  }
}
