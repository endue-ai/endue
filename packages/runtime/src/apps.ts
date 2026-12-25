import type { AppInfo, BridgeEvent, MissingApp } from "@endue-ai/bridge";
import { AppCommands } from "./app-commands";
import type { AppHostDeps, AppHostOptions } from "./app-host-deps";
import type { AppMessage } from "./app-messages";
import { surfaceUrl } from "./app-origins";
import { readTitleMessages, retitle } from "./app-title-messages";
import { AppAsks } from "./apps-asks";
import { PageChecks } from "./apps-checks";
import { closeSessions } from "./apps-db";
import {
  appChanged,
  broadcast,
  type ChangeHost,
  type EventRoutes,
  forwardCalls,
  routeEvent,
} from "./apps-events";
import { AppGreetings } from "./apps-greetings";
import { greeting } from "./apps-init";
import { enableForLaunch, hasSurface, type LaunchAppOptions, MANAGE_APPS } from "./apps-launch";
import { WindowSearch } from "./apps-search";
import { type SharedMessage, SharedMessages } from "./apps-shared";
import { AppStores } from "./apps-stores";
import { windowSpec } from "./apps-window";
import { CommandError } from "./commands";
import { type Dnd, installDnd } from "./dnd/install";
import { cannotLoad, Sleepers } from "./frames/sleepers";
import { AppInstances, appOf, instanceNumber } from "./instances";
import { Owners } from "./owners";
import { now, phase } from "./timing";

export type { AppHostDeps, AppHostOptions } from "./app-host-deps";

/** Mounts app surfaces and routes calls as the app owning each window (ADR 0212). */
export class AppHost {
  readonly #deps: AppHostDeps;
  readonly #options: AppHostOptions;
  readonly #mounted = new Map<string, AppInfo>();
  readonly #instances = new AppInstances();
  readonly #search = new WindowSearch(this.#instances, this.#mounted);
  readonly #state = new Map<string, unknown>();
  /** Turns, watches, subscriptions, processes, by window: kept while one is put away (#160). */
  readonly #owners = new Owners();
  readonly #asks = new AppAsks();
  readonly #shared = new SharedMessages();
  readonly #greetings = new AppGreetings();
  /** When each app mounting now got its surface: its `mount <id>` phase ends at its hello. */
  readonly #mounting = new Map<string, number>();
  readonly #commands: AppCommands;
  readonly #titles: ReturnType<typeof readTitleMessages>;
  /** Which windows hear each core event, and what an app's change does (`apps-events.ts`). */
  readonly #routes: EventRoutes;
  readonly #changes: ChangeHost;
  /** Apps that were not ready when last listed: one of them turning ready on an update mounts. */
  #unready = new Set<string>();
  /** The apps the last app.list answered as missing (ADR 0963). */
  #missing: readonly MissingApp[] = [];
  #offEvents: (() => void) | undefined;
  /** Apps whose frame the runtime unloaded, until the next one says hello (ADR 0070). */
  readonly #sleepers = new Sleepers((id) => this.#deps.wake?.(id) === true);
  readonly #dnd: Dnd;
  readonly #background = new Set<string>();
  /** Apps that open no window as they next turn on: a profile brings them back (ADR 0456). */
  readonly quiet = new Set<string>();
  /** What pages report about themselves after they loaded, for Eris's app tools (#1937). */
  readonly checks = new PageChecks();
  /** What pages save and read, for those that keep it together with somebody else's (ADR 0964). */
  readonly stores: AppStores;

  constructor(deps: AppHostDeps, options: AppHostOptions) {
    this.#deps = deps;
    this.#options = options;
    const late = () => retitle(this.#changes, this.#commands, deps);
    this.#titles = readTitleMessages(options.url, deps.language ?? (() => "en"), late);
    this.#commands = new AppCommands(deps.bridge, {
      launch: (id, options) => this.launch(id, options),
      post: (id, message) => this.#post(this.#instances.resolve(id) ?? id, message),
    });
    this.stores = new AppStores({
      bridge: deps.bridge,
      post: (key, message) => this.#post(key, message),
      share: (message, app, drop) => this.share(message, app, drop),
    });
    this.#routes = {
      stores: this.stores,
      owners: this.#owners,
      commands: this.#commands,
      instances: this.#instances,
      mounted: this.#mounted,
      post: (key, message) => this.#post(key, message),
      bridge: deps.bridge,
    };
    this.#changes = {
      mounted: this.#mounted,
      unready: (id) => this.#unready.has(id),
      windows: (id) => this.#instances.of(id),
      list: (wait) => this.#list(wait),
      mount: (info) => this.#mount(info, this.quiet),
      unmount: (id) => this.#unmount(id),
      dropOwners: (key) => this.#owners.drop(key),
      reload: (key, info) => {
        const src = surfaceUrl(this.#options, info, instanceNumber(key));
        if (!this.#sleepers.dozing(key)) this.#reload(key, src);
      },
      rise: (id) => this.quiet.delete(id) || this.#sleepers.rise(id),
      retitle: late,
    };
    deps.onLanguage?.(late);
    this.#dnd = installDnd(deps, () => this.#instances.keys(), this.#mounted);
  }

  async start(): Promise<void> {
    this.#deps.win.addEventListener("message", this.#onMessage);
    this.#offEvents = this.#deps.bridge.onEvent((event) => this.#onEvent(event));
    const start = now();
    const all = await this.#list();
    await this.#listed(all);
    // Whatever goes wrong deciding it, every app mounts as before.
    const at = await this.#deps.atStart?.(all).catch(() => undefined);
    for (const info of all) this.#mount(info, at?.asleep, at?.windows.get(info.id));
    phase("app list", start);
  }

  async launch(
    id: string,
    wait: boolean | LaunchAppOptions = false,
    mayEnable?: () => Promise<void>,
  ): Promise<void> {
    const info = (await this.#list()).find((p) => p.id === id);
    if (!info || !this.#eligible(info)) throw new Error(`No launchable app ${id}`);
    const options = typeof wait === "boolean" ? { waitForReady: wait, mayEnable } : wait;
    const { background, waitForReady } = options;
    if (background && (!this.#mounted.has(id) || this.#sleepers.dozing(id)))
      this.#background.add(id);
    try {
      this.#mount(await enableForLaunch(this.#deps.bridge, info, options));
      // An app whose first window closed while others stayed shows the one in use.
      const key = this.#instances.resolve(id) ?? id;
      this.#sleepers.rise(key);
      if (!background) this.#deps.show?.(key, true);
      if (waitForReady) await this.whenReady(key);
    } finally {
      this.#background.delete(id);
    }
  }

  /** Open the windows of those of `ids` that are on and have none; none takes the focus. */
  async open(ids: readonly string[]): Promise<void> {
    for (const info of (await this.#list()).filter(({ id }) => ids.includes(id))) {
      this.#mount(info);
      this.#sleepers.rise(info.id);
    }
  }

  /** Open another window of a mounted app (ADR 0212): its key; its frame may still connect.
   * `before` hears the key, none that is `taken`, for the tab that takes it (ADR 0270). */
  another(id: string, before?: (key: string) => void, taken?: (key: string) => boolean): string {
    const info = this.#mounted.get(id);
    if (!info) throw new Error(`${id} is not running`);
    const key = this.#instances.mint(id, taken);
    before?.(key);
    this.#open(info, key);
    return key;
  }

  mounted(): string[] {
    return [...this.#mounted.keys()];
  }

  /** The windows open now: an app's, the first it opened first, or every mounted app's. */
  instances(app?: string): string[] {
    return app === undefined ? this.#instances.keys() : this.#instances.of(app);
  }

  /** An app's window in use: the one that last had the focus (`focused`) or called the desk. */
  inUse(app: string): string | undefined {
    return this.#instances.inUse(app);
  }
  readonly focused = (key: string): void => this.#instances.touch(key);

  /** Whether a window has no live frame until its next hello: it started asleep, or unloaded. */
  asleep(id: string): boolean {
    return this.#instances.has(id) && this.#sleepers.asleep(id);
  }

  /** Open the surface of an app that started asleep (#590); nothing for any other. */
  wake(id: string): void {
    this.#sleepers.rise(id);
  }

  /** Send a window (an app's in use by its id) a message by name (`ctx.commands.on` in the SDK). */
  command(id: string, name: string, args?: unknown): void {
    const key = this.#instances.resolve(id);
    if (key !== undefined) this.#post(key, { type: "desk:command", name, args });
  }

  /** Ask a window (an app's in use by its id) and wait for its answer (desk.files.visit). */
  request(id: string, name: string, args?: unknown): Promise<unknown> {
    const key = this.#instances.resolve(id);
    if (key === undefined)
      return Promise.reject(new CommandError("unknown_command", `${id} is not running`));
    if (!this.greeted(key)) return this.whenReady(key).then(() => this.request(key, name, args));
    return this.#asks.ask(key, name, (call) =>
      this.#post(key, { type: "desk:command", name, args, call }),
    );
  }

  /** Resolves once a window has connected (said hello); rejects if it stops first. */
  whenReady(id: string): Promise<void> {
    const key = this.#instances.resolve(id) ?? id;
    if (this.greeted(key)) return Promise.resolve();
    if (this.#sleepers.asleep(key)) this.#sleepers.rouse(key);
    return this.#greetings.next(key);
  }

  /** Take a window away for the session, as `desk:close` does: its database sessions end (ADR 0339).
   * An app's last window, or its first, closes the app; its manifest's commands stay (#565). */
  unmount(id: string): void {
    const app = appOf(id);
    // A later window that is not open (a tab kept from an earlier session) takes nothing with it.
    if (app !== id && !this.#instances.has(id)) return;
    const others = this.#instances.of(app).filter((key) => key !== id);
    if (others.length > 0 && this.#instances.has(id)) this.#close(id);
    else this.#unmount(app, true);
  }

  /** Whether an app's frame said hello since it last loaded, so it can answer the desk. */
  greeted(id: string): boolean {
    return this.#greetings.greeted(id, this.#deps.frame(id));
  }

  /** Whether the desk waits for an answer from an app, besides `except`. */
  busy(id: string, except?: string): boolean {
    return this.#asks.busy(id, except);
  }

  /** The runtime took an app's frame away (ADR 0070): `state` goes to its next init as
   * `restored`, what the gone frame was asked is cancelled; the app stays mounted. */
  unloaded(id: string, state: unknown): void {
    if (!this.#instances.has(id)) return;
    this.#greetings.forget(id);
    this.#sleepers.sleep(id, state);
    this.#cancel(id, "was unloaded before it answered");
  }

  /** Keep a message for every app (the theme) or one's windows (ADR 0398), sent now and at init. */
  share(message: SharedMessage, app?: string, drop = false): void {
    if (!this.#shared.keep(message, app, drop)) return;
    for (const key of this.instances(app)) this.#post(key, message);
  }

  stop(): void {
    this.#deps.win.removeEventListener("message", this.#onMessage);
    this.#offEvents?.();
    this.#dnd.stop();
    for (const id of this.mounted()) this.#unmount(id);
  }

  async #list(wait?: number): Promise<AppInfo[]> {
    const { apps, missing } = await this.#deps.bridge.call("app.list", { scope: MANAGE_APPS });
    this.#missing = missing ?? [];
    this.#unready = new Set(apps.filter((p) => p.status !== "ready").map((p) => p.id));
    return this.#titles.list(apps, wait);
  }

  /** Mount and unmount as `mayMount` says now: the roles setting changed (ADR 0104). */
  async reconcile(): Promise<void> {
    const all = await this.#list();
    for (const info of all) {
      if (this.#eligible(info)) this.#mount(info);
      else this.#unmount(info.id);
    }
    await this.#commands.prepare(all.filter((info) => this.#eligible(info)));
  }

  #eligible(info: AppInfo): boolean {
    return hasSurface(info, this.#options.native) && this.#deps.mayMount?.(info) !== false;
  }

  async #listed(all: AppInfo[]): Promise<void> {
    this.#deps.listed?.(all, this.#missing);
    await this.#commands.prepare(all.filter((info) => this.#eligible(info)));
  }

  /** Mount an app with windows `keys`: each opens now, or on its first use if `asleep` (#590). */
  #mount(app: AppInfo, asleep?: ReadonlySet<string>, keys: readonly string[] = [app.id]): void {
    if (!app.enabled || this.#mounted.has(app.id) || !this.#eligible(app)) return;
    const info = this.#titles.now(app);
    this.#mounted.set(info.id, info);
    for (const key of keys) this.#open(info, key, asleep?.has(key));
    this.#commands.mounted(info);
  }

  /** Open window `key` of a mounted app: its surface opens now, or on its first use (#590). */
  #open(info: AppInfo, key: string, asleep = false): void {
    this.#instances.add(key);
    const open = () => {
      this.#mounting.set(key, now());
      // The revision and the title as they are when the surface opens: they may change while it sleeps.
      const latest = this.#mounted.get(info.id) ?? info;
      this.#deps.open(windowSpec(this.#options, latest, key, this.#background.delete(key)));
    };
    if (asleep) this.#sleepers.doze(key, open);
    else this.#sleepers.load(key, open);
  }

  #unmount(id: string, closed = false): void {
    this.#commands[closed ? "closed" : "unmounted"](id);
    if (!this.#mounted.delete(id)) return;
    for (const key of this.#instances.of(id)) this.#close(key);
  }

  /** Close one window: what it was asked is cancelled; a window after the first forgets its work. */
  #close(key: string): void {
    if (!this.#instances.delete(key)) return;
    this.#greetings.stop(key, new CommandError("cancelled", `${key} stopped`));
    this.#mounting.delete(key);
    // One that never woke has no surface to close.
    const opened = !this.#sleepers.dozing(key);
    this.#sleepers.forget(key);
    this.#cancel(key, "stopped before it answered");
    this.#search.closed(key, this.#deps.bridge);
    closeSessions(this.#owners, key, this.#deps.bridge);
    if (key !== appOf(key)) {
      this.#state.delete(key);
      this.#owners.drop(key);
    }
    if (opened) this.#deps.close(key);
  }

  #cancel(id: string, why: string): void {
    this.#dnd.gone(id);
    this.#asks.cancel(id, `${id} ${why}`);
  }

  /**
   * Load an app's new revision in its frame, in place. The reload pings the page on the frame
   * first, while it still counts as greeted, so what it sent (its last desk:state) is in before it
   * goes (#84). From then on what needs the app's answer waits for the new page's hello, as on a
   * first load, and what the page it leaves was asked and has not answered by then is cancelled
   * then (#142). One asleep or still loading waits for a hello already.
   */
  #reload(id: string, src: string): void {
    this.#deps.reload(id, src);
    if (this.#sleepers.waits(id)) return;
    this.#greetings.forget(id);
    this.#sleepers.reload(id);
    this.#asks.leaving(id);
  }

  #onEvent(event: BridgeEvent): void {
    if (routeEvent(event, this.#routes) || event.event !== "app.changed") return;
    broadcast(event, this.#routes);
    void this.#list().then((all) => this.#listed(all));
    appChanged(event.data, this.#changes);
  }

  #post(id: string, message: unknown): void {
    if (!this.#sleepers.waits(id)) {
      this.#deps.frame(id)?.postMessage(message, "*");
      return;
    }
    if (this.#sleepers.dozing(id)) {
      const { event } = message as { event?: BridgeEvent };
      if (this.#commands.background(event)) this.#background.add(id);
      else if (this.#commands.asked(event)) this.#deps.uncover?.();
    }
    if (this.#sleepers.hold(id, message) === "stuck")
      this.#commands.refuse(message, appOf(id), cannotLoad(id));
  }

  readonly #onMessage = (event: MessageEvent): void => {
    const id = this.#instances.keys().find((key) => this.#deps.frame(key) === event.source);
    if (!id) return;
    const message = event.data as AppMessage;
    if (this.#dnd.message(id, message) || this.checks.message(appOf(id), message)) return;
    if (this.stores.message(id, message)) return;
    switch (message?.type) {
      case "desk:hello": {
        const mounting = this.#mounting.get(id);
        if (this.#mounting.delete(id) && mounting !== undefined) phase(`mount ${id}`, mounting);
        // A new page: what the one it replaced was asked and did not answer, it never will.
        this.#asks.cancel(id, `${id} reloaded before it answered`, "left");
        const { restored, waited } = this.#sleepers.woke(id);
        const lang = this.#deps.language?.();
        const init = greeting(id, this.#state.get(id), restored, this.#shared, this.#mounted, lang);
        for (const sent of [...init, ...waited]) this.#post(id, sent);
        this.#greetings.hello(id, this.#deps.frame(id));
        break;
      }
      case "desk:state":
        this.#state.set(id, message.state);
        break;
      case "desk:close":
        // The app is done with this window for the session (the first run, for example).
        this.unmount(id);
        break;
      case "desk:visible":
        this.#deps.show?.(id, message.visible === true);
        break;
      case "desk:key":
        this.#deps.key?.(id, message.key);
        break;
      case "desk:ready":
      case "desk:failed":
        // A window that fails to start counts against its app (ADR 0061).
        this.#deps.outcome?.(appOf(id), message.type === "desk:ready");
        break;
      case "desk:reply":
        this.#asks.reply(id, message);
        break;
      case "desk:calls":
        void forwardCalls(id, message.calls, this.#routes, this.#search);
        break;
    }
  };
}
