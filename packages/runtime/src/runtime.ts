import type { BridgeClient } from "@endue-ai/bridge";
import { appSettings, personalOf } from "./app-settings";
import { AppHost, type AppHostOptions } from "./apps";
import { anotherWindow, defineOpenApp } from "./apps-open";
import { type Clock, realClock, tween } from "./clock";
import { installDescribe } from "./describe/install";
import { appWindowed } from "./display";
import { Edges, edgeOf } from "./edges";
import { surfaceFocus } from "./focus-surface";
import { installFrames } from "./frames/install";
import { startsAsleep } from "./frames/start-asleep";
import { keepState } from "./frames/state";
import { PolicyHub } from "./hub";
import { listenForShortcuts, type Platform, ShortcutRouter } from "./input";
import { installInspect } from "./inspect/install";
import type { Notice } from "./notify";
import type { SurfacePages } from "./pages/types";
import { installAliases } from "./policies/aliases";
import { installAppTools } from "./policies/app-tools";
import { installBuffers } from "./policies/buffers";
import type { DeskContext } from "./policies/context";
import { installCustomize } from "./policies/customize";
import { keepLooks } from "./policies/design";
import { deskFolder } from "./policies/desk-folder";
import { installDisplay } from "./policies/display";
import { installFiles } from "./policies/files";
import type { FileFilter } from "./policies/files-open";
import { installGithubWork } from "./policies/github-work";
import { installKeys } from "./policies/keys";
import { installKeysFile } from "./policies/keys-file";
import { installLanguage } from "./policies/language";
import { installNotify } from "./policies/notify";
import { installPalette } from "./policies/palette";
import { installProfiles } from "./policies/profiles";
import { installSession } from "./policies/session";
import { installSettingCommands } from "./policies/settings-commands";
import { installTheme } from "./policies/theme";
import { installWorkspaceTools } from "./policies/workspace-tools";
import { chosenOf, mayMount, ROLES_SETTING } from "./roles";
import type { Runtime, RuntimeApps } from "./runtime-api";
import type { SettingsLanguage } from "./settings-ui/copy";
import { installLiveSettingsWindow } from "./settings-ui/live-window";
import { brokenRecordNotice, installStart, type StartInfo } from "./start";
import { SurfaceHost, type SurfaceSpec } from "./surfaces";
import { applyTheme } from "./theme";
import { timed } from "./timing";
import { connectViews, type HostViews, type ViewRouting } from "./views";
import type { WindowHost } from "./window-host";

export type { Runtime, RuntimeApps, RuntimeProfiles } from "./runtime-api";

export interface RuntimeOptions {
  voice?: import("./eris/local-voice").ErisVoiceHost;
  /** The element the desk takes over. */
  root: HTMLElement;
  bridge: BridgeClient;
  /** Inject a ManualClock in tests; defaults to the browser clock. */
  clock?: Clock;
  platform?: Platform;
  language?: SettingsLanguage;
  /** Mount the core's UI apps; without it the desk shows only what callers open. */
  apps?: AppHostOptions;
  /** Native shells can bring a newly shown overlay to the foreground. */
  onSurfaceShown?(id: string): void;
  /** Where the theme's tokens and data-scheme go; `root` unless a host (the shell) wraps the desk. */
  themeRoot?: HTMLElement;
  /** Views a host draws itself (the shell's panes): focus cycling and buffers reach them too. */
  views?: HostViews;
  /** Where normal content and side panels go: the shell's movable windows. */
  windows?: WindowHost;
  /**
   * How each surface's page is reached: in the app a browser of its own that the compositor draws
   * (`remotePages`); without it, sandboxed frames of this page (ADR 0160).
   */
  pages?: SurfacePages;
  /** Native hosts may pick a file, one `filter` takes; null means the person cancelled. */
  pickFile?: (filter?: FileFilter) => Promise<string | null>;
  /** The host's name for a file, links followed and home as `~`, so one file is one buffer. */
  realPath?: (path: string) => Promise<string>;
  /** What the host found at start (ADR 0061), and how it starts the desk again without safe mode. */
  start?: StartInfo;
  relaunch?: () => void | Promise<void>;
}

export type { WindowHost } from "./window-host";

const FADE_MS = 240;
/** Mount the desk's system surface (ADR 0160). The compositor places surfaces when present,
 * and the desk without a window host displays them in opening order. */
export function createRuntime(options: RuntimeOptions): Runtime {
  const { root, bridge } = options;
  const clock = options.clock ?? realClock();
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? window;
  root.classList.add("desk");
  root.replaceChildren();
  applyTheme(options.themeRoot ?? root);

  const container = doc.createElement("main");
  container.className = "desk-surfaces";
  const statusLine = doc.createElement("footer");
  statusLine.className = "desk-status";
  statusLine.setAttribute("role", "status");
  statusLine.setAttribute("aria-live", "polite");
  statusLine.style.opacity = "0";
  root.append(container, statusLine);

  const hub = new PolicyHub(bridge);
  const { commands } = hub;
  const shortcuts = new ShortcutRouter({ platform: options.platform ?? "other" });
  // Set once desk.buffers is installed: the surface in use decides the buffer in use.
  let onSurfaceFocus: (id: string) => void = () => {};
  // Set once the frames are installed: the focus order decides which frames stay live (ADR 0134).
  let focusMoved: (id: string | null) => void = () => {};
  const surfaces = new SurfaceHost(
    container,
    (id) => {
      shortcuts.focus(id);
      focusMoved(id);
      onSurfaceFocus(id);
    },
    new Edges(container),
    options.pages,
  );

  const offKeys = listenForShortcuts(win, shortcuts);

  let appHost: AppHost | undefined;
  const ctx: DeskContext = {
    ...(options.voice ? { voice: options.voice } : {}),
    hub,
    root,
    win,
    clock,
    bridge,
    shortcuts,
    surfaces,
    share: (message, app, drop) => appHost?.share(message, app, drop),
    request: (app, command, args) =>
      appHost
        ? appHost.request(app, command, args)
        : Promise.reject(new Error(`${app} is not running`)),
    mounted: (app) => appHost?.mounted().includes(app) ?? false,
    launch: (app, automatic) =>
      appHost?.launch(app, { automatic }) ?? Promise.reject(new Error("no app host")),
    whenReady: (app) =>
      appHost ? appHost.whenReady(app) : Promise.reject(new Error("no app host")),
    unmount: (app) => {
      if (routing.owns(app)) views?.close(app);
      else if (appHost) appHost.unmount(app);
      else closeSurface(app);
    },
    instances: (app) => appHost?.instances(app) ?? [],
    another: (app) => appHost?.another(app) ?? app,
    inUse: (app) => appHost?.inUse(app),
  };
  const theme = installTheme(ctx, options.themeRoot, options.apps?.url);
  const customize = installCustomize(ctx, !!options.start?.safe);
  const notify = installNotify(ctx, statusLine);
  const speech = installLanguage(ctx, options.language);
  const keys = installKeys(ctx, speech.current(), notify.notify);
  const preferences = installSettingCommands(hub, bridge);
  const settingsWindow = installLiveSettingsWindow(ctx, keys, preferences, speech);
  const aliases = installAliases(ctx);
  const palette = installPalette(ctx);
  installWorkspaceTools(commands, bridge);
  installGithubWork(commands, bridge);
  const show = (id: string) => options.windows?.show?.(id) ?? undefined;
  const moved = (id: string | null) => focusMoved(id);
  const focusing = surfaceFocus({ root, shortcuts, surfaces, show, moved });
  const { focus: focusSurface, follow: followSurface } = focusing;
  const { views, windows } = options;
  let routing: ViewRouting = { owns: () => false, dispose: () => {} };
  const focusAny = (id: string | null) => {
    if (!id || !routing.owns(id)) return focusSurface(id);
    focusSurface(null);
    return views?.focus(id) ?? undefined;
  };
  const display = installDisplay(ctx, {
    focus: focusAny,
    visible: () => [
      ...(views?.ids() ?? []),
      ...surfaces.ids().filter((id) => surfaces.visible(id)),
    ],
    focused: () => shortcuts.focused ?? views?.focused() ?? null,
  });
  // Windows out of sight are unloaded, their state kept (ADR 0070); every frame is watched (#39).
  const frames = installFrames(ctx, { windows, host: () => appHost, lang: speech.current() });
  focusMoved = (id) => frames.focused(id);
  const inSight = (id: string) => surfaces.get(id) === undefined || surfaces.visible(id);
  const buffers = installBuffers(ctx, { focus: focusAny, inSight });
  const appTools = installAppTools(ctx, {
    opened: (id) => ctx.mounted(id) || surfaces.get(id) !== undefined || routing.owns(id),
    confirmClose: buffers.confirmAppClose,
  });
  routing = connectViews(views, buffers);
  const broken = (key: string) => notify.notify(brokenRecordNotice(key, options.start?.dataDir));
  const files = installFiles(
    ctx,
    buffers,
    notify.notify,
    options.pickFile,
    broken,
    options.realPath,
  );
  const actions = {
    focus: focusSurface,
    focused: () => shortcuts.focused,
    notices: () => notify.notifications.history(),
    restoreNotices: (notices: Notice[]) => notify.notifications.restore(notices),
  };
  const session = installSession(ctx, buffers, actions, { hold: !!options.start?.safe, broken });
  const { start: info, relaunch } = options;
  const start = installStart(ctx, { notify: notify.notify, save: session.save, info, relaunch });
  // The person's files in ~/.desk (ADR 0079): saved profiles, and key bindings in keys.yaml.
  const folder = deskFolder(bridge);
  const profiles = installProfiles(ctx, (input) => notify.notify(input), folder);
  const keysFile = installKeysFile(ctx, (input) => notify.notify(input), folder);
  const about = installDescribe(ctx, { keys, profile: profiles.active, notify: notify.notify });
  const inspect = installInspect(ctx, { buffers: buffers.buffers, views, frames });
  notify.notifications.onPush(() => session.changed());
  onSurfaceFocus = (id) => {
    buffers.focused(id);
    session.changed();
  };
  keepLooks(session, hub.settings);
  keys.onQuit(() => notify.notifications.dismiss());
  keys.onQuit(() => {
    if (commands.has("desk.palette.cancel"))
      void commands.run("desk.palette.cancel").catch(() => {});
  });
  const showStatus = (text: string) => {
    notify.setBase(text);
    const durationMs = theme.state().reducedMotion ? 0 : FADE_MS;
    void tween(clock, { from: 0, to: 1, durationMs }, (value) => {
      statusLine.style.opacity = String(Math.round(value * 1000) / 1000);
    });
  };

  const ready = bridge.call("perm.query", {}).then(
    async () => {
      await Promise.all([hub.readInit(bridge), files.load(), preferences.load()]);
      await Promise.all([commands.settled(), speech.loaded()]);
      showStatus(`endue ready · bridge: ${bridge.adapterName}`);
      if (hub.initProblem) {
        notify.notify({
          caller: "desk",
          title: "init.yaml is not in force",
          body: hub.initProblem,
          level: "warning",
        });
      }
    },
    () => showStatus(`endue cannot reach the core · bridge: ${bridge.adapterName}`),
  );
  const openSurface = (spec: SurfaceSpec) => {
    const decision = display.decide(spec);
    const windowed =
      options.windows !== undefined && !["overlay", "bottom"].includes(decision.area);
    const placed = { ...spec, placement: decision.area };
    const section = surfaces.open(placed, windowed ? null : undefined);
    if (windowed) options.windows?.adopt(placed, section);
    display.sizeEdge(section, decision);
    if ((windowed || takesBuffer(decision.area)) && !spec.hidden) {
      buffers.surfaceOpened(spec.id, spec.title);
    }
    const modal = root.querySelector(".desk-surface--overlay:not([hidden])");
    if (decision.focus && !spec.hidden && (decision.area === "overlay" || !modal)) {
      focusSurface(spec.id);
    }
    frames.opened(placed, windowed);
  };
  function closeSurface(id: string) {
    frames.closed(id);
    surfaces.close(id);
    options.windows?.release(id);
    buffers.surfaceClosed(id);
    if (shortcuts.focused === id) shortcuts.focus(null);
  }

  let apps: RuntimeApps | undefined;
  if (!options.apps) void ready.then(() => keysFile.start()).then(() => session.restore());
  if (options.apps) {
    const host = new AppHost(
      {
        bridge: appSettings(bridge, personalOf(hub, preferences)),
        win,
        language: speech.current,
        open: openSurface,
        close: closeSurface,
        reload: (id, src) => frames.reload(id, src),
        frame: (id) => surfaces.frame(id),
        show: (id, visible) => {
          surfaces.show(id, visible);
          if (visible) {
            options.windows?.show?.(id);
            options.onSurfaceShown?.(id);
          }
        },
        key: (id, key) => {
          shortcuts.focus(id);
          shortcuts.handle(key);
        },
        listed: (all) => hub.apply(all),
        outcome: (id, ok) => start.outcome(id, ok),
        wake: (id) => frames.wake(id),
        // A role named in desk.roles is its provider's alone (ADR 0104).
        mayMount: (info) => mayMount(info, chosenOf(hub.settings.get(ROLES_SETTING))),
        // Under a window host the side surfaces are windows: a closed one stays closed (#163).
        startAsleep: async (all) =>
          startsAsleep(all, surfaces.returning(await session.shows()), {
            windows: options.windows !== undefined,
          }),
      },
      options.apps,
    );
    appHost = host;
    hub.settings.onChange((keys) => keys.includes(ROLES_SETTING) && void host.reconcile());
    defineOpenApp({
      commands,
      bridge,
      launch: (id, waitForReady, mayEnable) => host.launch(id, { waitForReady, mayEnable }),
      focus: focusSurface,
      windowed: (info) => appWindowed(info, hub.policy.display, windows !== undefined),
      openWindow: anotherWindow(host, focusSurface),
    });
    apps = {
      // A desk without app:manage still works: it shows no apps and says why (start.failed).
      ready: ready
        .then(() => Promise.all([host.start(), keysFile.start()]))
        // The desk's built-ins are in the registry before profiles and the session run them.
        .then(() => timed("command registry", () => commands.settled()))
        .then(() => timed("profile start", () => profiles.start()))
        .then(() => session.restore().then(() => files.settle()))
        .then(() => commands.settled())
        .catch(start.failed),
      mounted: () => host.mounted(),
      command: (id, name, args) => host.command(id, name, args),
      unmount: (id) => host.unmount(id),
      wake: (id) => host.wake(id),
      another: (id, before) => host.another(id, before),
      keep: (id, surface) => keepState(host, id, surface),
      listed: () => hub.apps,
      onListed: (listener) => hub.onPolicy(() => listener()),
    };
  }

  return {
    ready,
    shortcuts,
    apps,
    commands,
    settings: hub.settings,
    preferences,
    settingsWindow,
    keymap: keys.keymap,
    buffers: buffers.buffers,
    frames: frames.responses,
    profiles: {
      active: () => profiles.active(),
      list: () => profiles.list(),
      saved: () => profiles.saved(),
      onChange: (listener) => profiles.onChange(listener),
    },
    onQuit: (handler) => keys.onQuit(handler),
    keep: (name, part) => session.keep(name, part),
    policy: () => hub.policy,
    notify: (input) => notify.notify(input),
    notices: notify,
    theme: () => theme.state(),
    themes: theme,
    designs: theme.designs,
    openSurface,
    closeSurface,
    focusSurface,
    followSurface,
    status: () => notify.text(),
    dispose() {
      appTools.dispose();
      settingsWindow.dispose();
      preferences.dispose();
      frames.dispose();
      routing.dispose();
      const policies = [speech, start, profiles, keysFile, folder, session, files, buffers];
      for (const policy of [about, inspect, ...policies, display, customize, palette, aliases]) {
        policy.dispose();
      }
      for (const policy of [keys, theme, notify]) policy.dispose();
      appHost?.stop();
      commands.dispose();
      offKeys();
      for (const id of surfaces.ids()) surfaces.close(id);
      root.replaceChildren();
    },
  };
}
/** Overlays and edge surfaces are the desk's chrome; every other surface is a buffer. */
const takesBuffer = (area: string) => area !== "overlay" && edgeOf(area) === undefined;
