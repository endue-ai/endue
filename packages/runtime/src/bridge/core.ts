/**
 * The core on the browser stub, for dev pages and tests (never shipped): the command registry
 * (cmd.*, as the stub keeps it), the installed apps from their app.json, app.setEnabled,
 * the store, init.yaml's start profile and settings, perm.query, and the stub's index of fixture items
 * (data.*, connector.*, view.*), and shell.open, which hands links to `open` (window.open on the dev
 * page) and only records reveals, and cmd.recent and app.stats over every call it answers.
 * The desk folder (`~/.desk`) is held in memory (`folder.ts`).
 * Built-in apps hold their manifest's permissions, as the core grants them at install. brain.ask
 * answers through `ask`, or through a scripted brain (`brain`) that streams its turns as the core
 * does; the theme market (theme.market.*, theme.import by url) downloads through `download`. More
 * methods come as handlers.
 */
import {
  type AppInfo,
  type AppManifest,
  type BrainTurnData,
  BridgeClient,
  type BridgeEvent,
  type BrowserStub,
  browserStub,
  type Item,
  type ItemSource,
  StubError,
  type StubHandlers,
  type StubOpened,
  stubCommands,
  type ThemeBundle,
  type ThemeIndex,
  type ThemeMarketListResult,
} from "@endue-ai/bridge";
import { literalFile } from "../policies/files-choices";
import { globMatch } from "../policy";
import { themeHandlers } from "./core-themes";
import { type StubFolder, stubFolder } from "./folder";
import { type ScriptedBrain, scriptedBrain } from "./scripted-brain";
import { searchHandlers } from "./search";

/** What the core's store holds for the runtime: memory, or localStorage to survive a reload. */
export interface CoreStore {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

export interface BrowserCoreOptions {
  /** The installed apps; `desk.*` ones are built in. */
  manifests: AppManifest[];
  /** Installed but turned off. Autoload apps start off anyway, as the core starts them. */
  off?: Iterable<string>;
  store?: CoreStore;
  init?: { profile?: string; settings?: Record<string, unknown>; problem?: string; file?: string };
  /**
   * brain.ask and brain.status answered from a script, as the core streams and checks them; it
   * answers brain.ask instead of `ask` when both are given.
   */
  brain?: ScriptedBrain;
  /** More methods (fs.write, ui.notify, ...), or the ones above answered differently. */
  handlers?: StubHandlers;
  /** The desk folder's files at start, by bridge path (`~/.desk/keys.yaml`). */
  files?: Record<string, string>;
  /** Hears the desk folder's files after every change, to keep them across a reload. */
  keepFiles?: (files: Record<string, string>) => void;
  /** Where shell.open's links go: a new window by default, nowhere without a window. */
  open?: (url: string) => void;
  /**
   * brain.ask's brain: the arguments it calls `tool` with for `prompt` (examples/brain-echo's
   * propose_theme in the fixtures), or undefined to answer in words. Without it brain.ask is not served.
   */
  ask?: (prompt: string, tool: string) => Record<string, unknown> | undefined;
  /**
   * The theme market's network: the bytes at an https URL (the fixture market, say). Without it
   * theme.market.list, theme.market.fetch and theme.import by url are not served.
   */
  download?: (url: string) => Promise<ArrayBuffer>;
}

export interface BrowserCore {
  client: BridgeClient;
  stub: BrowserStub;
  /** The desk folder (`~/.desk`) the runtime reads and writes, and the person edits by hand. */
  folder: StubFolder;
  /** app.list's answer, changed in place by app.setEnabled. */
  apps: AppInfo[];
  /** Put an item in the index, or replace it, as a sync would; subscribers hear data.changed. */
  upsert(item: Item): void;
  /** Take an item out of the index (false when it was not there); subscribers hear data.changed. */
  remove(source: ItemSource, id: string): boolean;
  /** Every shell.open the core let through, links and reveals, oldest first. */
  opened(): StubOpened[];
}

/** An in-memory store over `data`, which tests may read. */
export function memoryStore(data: Record<string, unknown> = {}): CoreStore {
  return {
    get: (key) => (key in data ? structuredClone(data[key]) : undefined),
    set: (key, value) => {
      data[key] = structuredClone(value);
    },
  };
}

/** A store in localStorage under `prefix`, so a reload finds what the last page kept. */
export function localStore(prefix: string): CoreStore {
  return {
    get: (key) => {
      const raw = localStorage.getItem(prefix + key);
      return raw === null ? undefined : JSON.parse(raw);
    },
    set: (key, value) => localStorage.setItem(prefix + key, JSON.stringify(value)),
  };
}

export function browserCore(options: BrowserCoreOptions): BrowserCore {
  const off = new Set(options.off ?? []);
  const store = options.store ?? memoryStore();
  const apps: AppInfo[] = options.manifests.map((manifest) => ({
    id: manifest.id,
    status: "ready",
    enabled: !off.has(manifest.id) && manifest.autoload !== true,
    ...(manifest.autoload === true && !off.has(manifest.id) ? { autoStart: true } : {}),
    builtIn:
      manifest.id.startsWith("desk.") ||
      ["endue.eris", "endue.explorer", "endue.player"].includes(manifest.id),
    revision: 1,
    manifest,
  }));
  // A built-in app holds what its manifest declares, as desk-core grants it at install.
  const grants = Object.fromEntries(
    apps
      .filter((p) => p.builtIn)
      .map((p) => [
        p.id,
        (p.manifest?.permissions ?? []).filter(
          (scope) =>
            !(
              (scope.permission === "fs:read" || scope.permission === "fs:write") &&
              scope.paths.includes("/**")
            ),
        ),
      ]),
  );
  const open = options.open ?? newWindow;
  const registry = stubCommands(
    (event) => {
      if (
        event.event === "cmd.invoked" &&
        event.data.id === "desk.files.open" &&
        event.data.caller === "endue.explorer"
      ) {
        const { args, caller } = event.data;
        const path = typeof args?.path === "string" && literalFile(args.path);
        if (
          path &&
          args?.app === undefined &&
          args.grant !== false &&
          apps.some((app) => app.id === caller && app.builtIn && app.enabled) &&
          registry
            .state()
            .grants.some(
              ({ caller: owner, grant }) =>
                owner === caller &&
                grant.duration !== "once" &&
                grant.permission.permission === "fs:read" &&
                grant.permission.paths.some((pattern) => globMatch(pattern, path)),
            )
        ) {
          stub.emit({ ...event, data: { ...event.data, fileOpenGranted: true } });
          return;
        }
      }
      stub.emit(event);
    },
    {
      grants,
      open: ({ target, reveal }) => {
        if (!reveal) open(target);
      },
    },
  );
  const themes = themeHandlers(apps, (event) => stub.emit(event));
  const served: StubHandlers = {
    ...registry.handlers,
    ...searchHandlers(apps, store),
    ...themes,
    ...(options.download ? marketHandlers(options, apps, themes, options.download) : {}),
    "perm.query": () => ({ grants: [] }),
    "app.list": () => ({ apps: structuredClone(apps) }),
    "app.setEnabled": ({ app, enabled, automatic }, caller) => {
      const info = apps.find((p) => p.id === app);
      if (!info) throw new Error(`no app ${app}`);
      if (automatic && (!info.autoStart || (caller !== undefined && caller !== "desk")))
        throw new StubError("permission_denied", "automatic activation is unavailable");
      if (!automatic) delete info.autoStart;
      info.enabled = enabled;
      // The core drops an app's commands when it is turned off.
      if (!enabled) registry.drop(app);
      queueMicrotask(() =>
        stub.emit({
          event: "app.changed",
          data: { app, change: enabled ? "enabled" : "disabled", revision: info.revision },
        }),
      );
      return { app: structuredClone(info) };
    },
    "store.get": ({ key }) => {
      const value = store.get(key);
      return value === undefined ? {} : { value };
    },
    "store.set": ({ key, value }) => {
      store.set(key, value);
      return {};
    },
    ...(options.ask ? { "brain.ask": brainAsk(options.ask, (event) => stub.emit(event)) } : {}),
    "init.get": () => ({
      profile: options.init?.profile ?? "default",
      settings: options.init?.settings ?? {},
      ...(options.init?.problem ? { problem: options.init.problem } : {}),
      ...(options.init?.file ? { file: options.init.file } : {}),
    }),
    ...(options.brain ? scriptedBrain(options.brain, (event) => stub.emit(event)) : {}),
    ...options.handlers,
  };
  // The runtime's own files under ~/.desk; the rest of fs.* stays the page's.
  const emit = (event: BridgeEvent) => stub.emit(event);
  const desk = stubFolder(options.files ?? {}, emit, served, options.keepFiles);
  // Every call counts for app.stats, whoever answers it.
  const stub = browserStub({ ...served, ...desk.handlers }, registry.observe);
  return {
    client: new BridgeClient(stub),
    stub,
    folder: desk.folder,
    apps,
    upsert: registry.upsert,
    remove: registry.remove,
    opened: () => registry.state().opened,
  };
}

/** brain.ask in memory: the turn starts and completes a moment after the answer names it. */
function brainAsk(
  answer: NonNullable<BrowserCoreOptions["ask"]>,
  emit: (event: BridgeEvent) => void,
): NonNullable<StubHandlers["brain.ask"]> {
  let asks = 0;
  return ({ prompt, tool }) => {
    const turnId = `a${++asks}`;
    const turn = (data: Omit<BrainTurnData, "turnId">) =>
      emit({ event: "brain.turn", data: { turnId, ...data } });
    setTimeout(() => {
      turn({ kind: "started" });
      const structured = answer(prompt, tool.name);
      turn(structured ? { kind: "completed", structured } : { kind: "completed", text: prompt });
    }, 0);
    return { turnId };
  };
}

/**
 * The theme market in memory: the indexes desk.theme.markets lists (init.yaml's, else desk.theme's
 * default) merged by id, the first winning; a theme is installed when app.list has it, and has an
 * update when its version differs. Downloads are checked against their sha256 as the core checks them.
 */
function marketHandlers(
  options: BrowserCoreOptions,
  apps: AppInfo[],
  themes: StubHandlers,
  download: (url: string) => Promise<ArrayBuffer>,
): StubHandlers {
  const text = async (url: string) => new TextDecoder().decode(await download(url));
  const checked = async (url: string, sha256: string): Promise<ThemeBundle> => {
    const bytes = await download(url);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const hex = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (hex !== sha256)
      throw new StubError("invalid_params", `${url}: sha256 ${hex}, not ${sha256}`);
    return JSON.parse(new TextDecoder().decode(bytes)) as ThemeBundle;
  };
  const markets = (): string[] => {
    const own = options.init?.settings?.["desk.theme.markets"];
    const policy = options.manifests.find((m) => m.id === "desk.theme");
    const declared = policy?.contributes?.settings?.["desk.theme.markets"]?.default;
    const list = Array.isArray(own) ? own : Array.isArray(declared) ? declared : [];
    return list.filter((url): url is string => typeof url === "string");
  };
  const list = async (): Promise<ThemeMarketListResult> => {
    const result: ThemeMarketListResult = { themes: [], problems: [] };
    for (const market of markets()) {
      try {
        const index = JSON.parse(await text(market)) as ThemeIndex;
        if (index.format !== "desk-theme-index/1") throw new Error("not a theme index");
        for (const theme of index.themes) {
          if (result.themes.some((t) => t.theme.id === theme.id)) continue;
          const installed = apps.find((p) => p.id === theme.id)?.manifest?.version;
          const state =
            installed === undefined
              ? "available"
              : installed === theme.version
                ? "installed"
                : "update";
          const url = new URL(theme.url, market).href;
          result.themes.push({
            theme: { ...theme, url },
            market,
            state,
            ...(installed ? { installed } : {}),
          });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        result.problems.push({ market, message });
      }
    }
    return result;
  };
  const importBundle = themes["theme.import"];
  return {
    "theme.market.list": list,
    "theme.market.fetch": async ({ url, sha256 }) => ({ bundle: await checked(url, sha256) }),
    "theme.import": async (params, caller) => {
      if (!importBundle) throw new StubError("unsupported", "theme.import is not served");
      if (!params.url) return importBundle(params, caller);
      const bundle = await checked(params.url, params.sha256 ?? "");
      return importBundle({ bundle, scope: params.scope }, caller);
    },
  };
}

/** A link in a new window, without a way back to this page; nothing where there is no window. */
function newWindow(url: string): void {
  if (typeof window !== "undefined") window.open(url, "_blank", "noopener,noreferrer");
}
