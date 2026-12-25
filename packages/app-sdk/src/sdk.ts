import {
  BridgeCallError,
  type BridgeEvent,
  type BridgeMethod,
  type BridgeRequest,
  type BridgeResponse,
  type ParamsOf,
  type ResultOf,
} from "@endue-ai/bridge";
import { type AppCommands, commandsFor, spawnFor } from "./commands";
import {
  type AppEvents,
  type AppLog,
  type AppPerm,
  type AppSettings,
  contextFor,
  SURFACE,
  type SurfaceOptions,
} from "./context";
import { OUTLINE } from "./custom";
import { type AppData, type AppViews, dataFor } from "./data";
import { dndFor } from "./dnd";
import type { AppDnd } from "./dnd/types";
import { frameForms } from "./forms";
import { type AppMessages, messagesFor } from "./messages";
import { framePings } from "./ping";
import { type HostMessage, type ThemeState, type Transport, windowTransport } from "./protocol";
import { frameStart } from "./ready";
import { type AppSearch, searchFor } from "./search";
import { SURFACE_STATE, stateAnswer } from "./surface-state";
import { type AppUniversal, universalFor } from "./universal";

/** The bridge as an app sees it: calls are checked against the app's own grants. */
export interface AppBridge {
  call<M extends BridgeMethod>(method: M, params: ParamsOf<M>): Promise<ResultOf<M>>;
  onEvent(listener: (event: BridgeEvent) => void): () => void;
}

/** State the runtime keeps for the app across reloads of its surface. */
export interface AppState {
  get<T = unknown>(): T | undefined;
  set(value: unknown): void;
}

/** The app's own surface, and the other surfaces its manifest declares (ui.surface.*). */
export interface AppSurface {
  /** Open a surface the manifest declares (needs `ui:surface`); resolves with its handle. */
  open(surface: string, options?: SurfaceOptions): Promise<string>;
  /**
   * Close the surface `open` returned; without a handle, remove this frame's own surface for the
   * rest of this session (a finished first run, for example).
   */
  close(handle?: string): Promise<void>;
  /** Show a surface the manifest declares `hidden`; it takes the keyboard focus. */
  show(): void;
  hide(): void;
  /**
   * What to keep when the desk unloads this surface while nobody sees it (ui.surface.state, ADR
   * 0070): JSON up to 64 KiB, handed back as `restored` when it shows again. Without a provider the
   * surface comes back cold. Returns a function that removes the provider.
   */
  onUnload(provider: () => unknown): () => void;
  /** What `onUnload` kept before the desk last unloaded this surface; undefined on a cold start. */
  readonly restored: unknown;
}

/** The desk's theme, also applied to this frame as --desk-* custom properties. */
export interface AppTheme {
  get(): ThemeState | undefined;
  on(listener: (theme: ThemeState) => void): () => void;
}

export interface AppContext {
  appId: string;
  /**
   * Which of the app's windows this page is (ADR 0212): the app id for its first, `<app
   * id>@<n>` for the others a per-file opener opens. Every window calls as the app.
   */
  instance: string;
  bridge: AppBridge;
  state: AppState;
  surface: AppSurface;
  commands: AppCommands;
  search: AppSearch;
  theme: AppTheme;
  /** The app's words from its catalogs, in the desk's language (manifest `messages`, ADR 0250). */
  messages: AppMessages;
  settings: AppSettings;
  log: AppLog;
  events: AppEvents;
  perm: AppPerm;
  /** The desk's item index (data.*), under the app's data:read grants. */
  data: AppData;
  /** The person's views (view.*), under view:manage. */
  views: AppViews;
  /** Universal views: load any source of the universal data format and draw it (ADR 0087). */
  universal: AppUniversal;
  /** Drag and drop between apps: desk data out of this frame, drops into it (ADR 0119). */
  dnd: AppDnd;
}

export interface UiApp {
  mount(ctx: AppContext): void | Promise<void>;
}

type Pending = {
  method: BridgeMethod;
  resolve: (value: unknown) => void;
  reject: (e: unknown) => void;
};

/** This frame's start, watched from the moment the SDK loads (ADR 0061). */
const start = frameStart();
// The desk's pings are answered from the moment the SDK loads, whatever the app does (#39).
framePings();
// Forms fire submit in the frame even where the engine blocks sandboxed submission (Chromium).
frameForms();

/** Tell the desk how the start went: through the frame's watch, or the transport outside a frame. */
function report(transport: Transport, failure?: unknown): void {
  const message = failure instanceof Error ? failure.message : String(failure);
  if (start) {
    if (failure === undefined) start.ready();
    else start.failed(message);
  } else if (failure === undefined) transport.send({ type: "desk:ready" });
  else transport.send({ type: "desk:failed", message });
}

/** Set `<html lang>` to the desk's language, where there is a page. */
function pageLanguage(language: string): void {
  const root = typeof document === "undefined" ? undefined : document.documentElement;
  if (root) root.lang = language;
}

/** Called by defineUiApp once `mount` has finished, so commands that came early get answered. */
const mountedHooks = new WeakMap<AppContext, () => void>();
const usedByDefine = new WeakSet<AppContext>();

/**
 * Say hello to the host and resolve once it answers with the app id and saved state. Commands
 * that arrive before their handler is registered wait until the app has mounted.
 */
export function connect(transport: Transport = windowTransport()): Promise<AppContext> {
  return new Promise((resolve) => {
    let markMounted: () => void = () => {};
    const mounted = new Promise<void>((done) => {
      markMounted = done;
    });
    const pending = new Map<number, Pending>();
    const listeners = new Set<(event: BridgeEvent) => void>();
    const themeListeners = new Set<(theme: ThemeState) => void>();
    let queue: BridgeRequest[] = [];
    let nextId = 1;
    let state: unknown;
    let theme: ThemeState | undefined;

    const flush = () => {
      const calls = queue;
      queue = [];
      if (calls.length > 0) transport.send({ type: "desk:calls", calls });
    };
    const settle = (id: number, response: BridgeResponse) => {
      const call = pending.get(id);
      if (!call) return;
      pending.delete(id);
      if (response.ok) call.resolve(response.result);
      else call.reject(new BridgeCallError(call.method, response.error));
    };

    const bridge: AppBridge = {
      call: <M extends BridgeMethod>(method: M, given: ParamsOf<M>) =>
        new Promise<ResultOf<M>>((res, reject) => {
          const id = nextId++;
          pending.set(id, { method, resolve: res as (v: unknown) => void, reject });
          // A program started while serving an agent's, an MCP server's or a routine's command runs
          // within that caller's grants, or all of theirs when several are served (ADR 0692).
          const params = spawnFor(method, given, commands.servingNow());
          // Calls made in the same tick leave together in one postMessage.
          if (queue.length === 0) queueMicrotask(flush);
          queue.push({ id, method, params } as BridgeRequest);
        }),
      onEvent: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const commands = commandsFor(bridge as Parameters<typeof commandsFor>[0], mounted);
    const dnd = dndFor(transport);

    let messages = messagesFor({});
    const ctxFor = (appId: string, restored: unknown, instance = appId): AppContext => {
      const { open, ...groups } = contextFor(bridge, appId);
      const { data, views } = dataFor(bridge);
      const universal = universalFor({
        appId,
        call: (method, params) => bridge.call(method, params),
        // A run made for nobody else stays a two-argument run, as it always was.
        run: (id, args, options) =>
          options ? commands.api.run(id, args, options) : commands.api.run(id, args),
        query: (query, options) => (options ? data.query(query, options) : data.query(query)),
        subscribe: (query, listener, options) =>
          options
            ? data.subscribe(query, () => listener(), options)
            : data.subscribe(query, () => listener()),
        // The catalog answers the id itself for a message it lacks: the view's own words then.
        message: (id, params) => {
          const text = params ? messages.t(id, params) : messages.t(id);
          return text === id ? undefined : text;
        },
        events: (listener) =>
          bridge.onEvent((event) => listener(event as { event: string; data: unknown })),
      });
      return {
        appId,
        instance,
        bridge,
        state: {
          get: <T>() => state as T | undefined,
          set: (value) => {
            state = value;
            transport.send({ type: "desk:state", state: value });
          },
        },
        surface: {
          open,
          close: async (handle) => {
            if (handle === undefined) transport.send({ type: "desk:close" });
            else await bridge.call("ui.surface.close", { handle, scope: SURFACE });
          },
          show: () => transport.send({ type: "desk:visible", visible: true }),
          hide: () => transport.send({ type: "desk:visible", visible: false }),
          onUnload: (provider) => commands.api.on(SURFACE_STATE, stateAnswer(provider)),
          restored,
        },
        commands: commands.api,
        search: searchFor(bridge),
        data,
        views,
        universal,
        dnd: dnd.api,
        messages,
        theme: {
          get: () => theme,
          on: (listener) => {
            themeListeners.add(listener);
            return () => themeListeners.delete(listener);
          },
        },
        ...groups,
      };
    };
    let ctx: AppContext;

    transport.listen((message: HostMessage) => {
      if (dnd.handle(message)) return;
      switch (message.type) {
        case "desk:init":
          state = message.state;
          messages = messagesFor({
            language: message.language,
            folder: message.messages,
            load: transport.catalog && ((path) => transport.catalog?.(message.appId, path)),
          });
          // The page says its language, for screen readers and @endue-ai/ui's own words (DS-25).
          pageLanguage(messages.language());
          messages.onChange(pageLanguage);
          ctx = ctxFor(message.appId, message.restored, message.instance);
          mountedHooks.set(ctx, markMounted);
          // Without defineUiApp, handlers registered right after connect() count as mounted.
          setTimeout(() => {
            if (usedByDefine.has(ctx)) return;
            markMounted();
            report(transport);
          }, 0);
          resolve(ctx);
          break;
        case "desk:results":
          for (const { id, response } of message.results) settle(id, response);
          break;
        case "desk:event":
          commands.event(message.event);
          for (const listener of listeners) listener(message.event);
          break;
        case "desk:command": {
          const { name, args, call } = message;
          // The desk reads the page's elements for the person's changes (ADR 0398).
          const asked =
            name === OUTLINE && transport.outline
              ? Promise.resolve({ ok: true, result: transport.outline() })
              : commands.request(name, args);
          void asked.then((outcome) => {
            if (call !== undefined) transport.send({ type: "desk:reply", call, ...outcome });
          });
          break;
        }
        case "desk:language":
          messages.set(message.language);
          break;
        case "desk:theme":
          theme = message.theme;
          transport.theme?.(message.theme);
          for (const listener of themeListeners) listener(message.theme);
          break;
        case "desk:custom":
          transport.custom?.(message.custom, mounted);
          break;
      }
    });
    // Chords pressed inside the frame still reach the desk's keymap.
    transport.keys?.((key) => transport.send({ type: "desk:key", key }));
    transport.send({ type: "desk:hello" });
  });
}

/** Connect and mount. Resolves with the context once `mount` has finished. */
export async function defineUiApp(
  app: UiApp,
  transport: Transport = windowTransport(),
): Promise<AppContext> {
  const ctx = await connect(transport);
  usedByDefine.add(ctx);
  try {
    // The app mounts with its words in: its catalogs in the desk's language.
    await ctx.messages.ready;
    await app.mount(ctx);
  } catch (failure) {
    report(transport, failure);
    throw failure;
  } finally {
    mountedHooks.get(ctx)?.();
  }
  report(transport);
  return ctx;
}
