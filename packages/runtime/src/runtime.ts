import type { BridgeClient } from "@endue-ai/bridge";
import { appSettings, personalOf } from "./app-settings";
import { AppHost, type AppHostOptions } from "./apps";
import { anotherWindow, defineOpenApp } from "./apps-open";
import { type Clock, realClock } from "./clock";
import { installDescribe } from "./describe/install";
import { appWindowed } from "./display";
import { Edges } from "./edges";
import { surfaceFocus } from "./focus-surface";
import { installFrames } from "./frames/install";
import { startsAsleep, startWindows } from "./frames/start-asleep";
import { keepState } from "./frames/state";
import { PolicyHub } from "./hub";
import { listenForShortcuts, type Platform, ShortcutRouter } from "./input";
import { installInspect } from "./inspect/install";
import type { Notice } from "./notify";
import { installNeeded } from "./official/needed";
import type { SurfacePages } from "./pages/types";
import { installAliases } from "./policies/aliases";
import { installAppTools } from "./policies/app-tools";
import { installBuffers } from "./policies/buffers";
import { installClipboardTools } from "./policies/clipboard";
import type { DeskContext } from "./policies/context";
import { installCustomize } from "./policies/customize";
import { keepLooks } from "./policies/design";
import { deskFolder } from "./policies/desk-folder";
import { installDisplay } from "./policies/display";
import { mirrorEris } from "./policies/eris-approvals";
import { installFiles } from "./policies/files";
import type { FileFilter } from "./policies/files-open";
import { installGithubWork } from "./policies/github-work";
import { installKeys } from "./policies/keys";
import { installKeysFile } from "./policies/keys-file";
import { installLanguage } from "./policies/language";
import { installNotify } from "./policies/notify";
import { installPalette } from "./policies/palette";
import { installProcessTools } from "./policies/process-tools";
import { installProfiles } from "./policies/profiles";
import { installRoutines } from "./policies/routines";
import { installSession } from "./policies/session";
import { installSettingCommands } from "./policies/settings-commands";
import { startStatus } from "./policies/start-status";
import { installTheme } from "./policies/theme";
import { policyWords } from "./policies/words";
import { installWorkspaceTools } from "./policies/workspace-tools";
import { retitler } from "./retitle";
import { chosenOf, mayMount, ROLES_SETTING } from "./roles";
import type { Runtime, RuntimeApps } from "./runtime-api";
import type { SettingsLanguage } from "./settings-ui/copy";
import { installLiveSettingsWindow } from "./settings-ui/live-window";
import { brokenRecordNotice, installStart, type StartInfo } from "./start";
import { surfaceOpener } from "./surface-opener";
import { SurfaceHost } from "./surfaces";
import { applyTheme } from "./theme";
import { timed } from "./timing";
import { uncover as uncoverDesk } from "./uncover";
import { connectViews, type HostViews, type ViewRouting } from "./views";
import type { WindowHost } from "./window-host";

export type { Runtime, RuntimeApps, RuntimeProfiles } from "./runtime-api";

export interface RuntimeOptions {
  hearing?: import("./eris/hearing-model").ErisHearingHost;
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
    ...(options.hearing ? { hearing: options.hearing } : {}),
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
    hasWindow: (app) => ctx.instances?.(app).some((key) => surfaces.get(key)) ?? false,
    quietly: (app) => {
      if (!windows) return;
      const on = hub.apps.filter((p) => p.id === app).map((p) => ({ ...p, enabled: true }));
      if (startsAsleep(on, new Set(), sleep()).has(app)) appHost?.quiet.add(app);
    },
  };
  // Under a window host the side surfaces are windows too (#163); desk.roles names the desk's parts.
  const roles = () => chosenOf(hub.settings.get(ROLES_SETTING));
  const sleep = () => ({ windows: windows !== undefined, parts: new Set(Object.values(roles())) });
  const speech = installLanguage(ctx, options.language);
  const say = policyWords(ctx);
  const theme = installTheme(ctx, options.themeRoot, options.apps?.url);
  const customize = installCustomize(ctx, !!options.start?.safe);
  const notify = installNotify(ctx, statusLine);
  const keys = installKeys(ctx, speech.current(), notify.notify);
  const preferences = installSettingCommands(hub, bridge, say);
  const settingsWindow = installLiveSettingsWindow(ctx, keys, preferences, speech, notify.notify);
  const aliases = installAliases(ctx);
  const palette = installPalette(ctx);
  installWorkspaceTools(commands, bridge, say);
  installProcessTools(commands, bridge, clock, say);
  installClipboardTools(commands, bridge, notify.notify, say);
  installGithubWork(commands, bridge, say);
  installRoutines(ctx, notify.notify);
  const show = (id: string) => options.windows?.show?.(id) ?? undefined;
  const moved = (id: string | null) => focusMoved(id);
  const uncover = uncoverDesk(surfaces, commands);
  const focusing = { root, shortcuts, surfaces, show, uncover, moved };
  const { focus: focusSurface, follow: followSurface } = surfaceFocus(focusing);
  const { views, windows } = options;
  let routing: ViewRouting = { owns: () => false, dispose: () => {} };
  const focusAny = (id: string | null) => {
    if (!id || !routing.owns(id)) return focusSurface(id);
    focusSurface(null);
    uncover();
    return views?.focus(id) ?? undefined;
  };
  const display = installDisplay(ctx, {
    focus: focusAny,
    visible: () => [
      ...(views?.ids() ?? []),
      ...surfaces.ids().filter((id) => surfaces.visible(id)),
    ],
    focused: () => shortcuts.focused ?? views?.focused() ?? null,
    uncover,
  });
  // Windows out of sight are unloaded, their state kept (ADR 0070); every frame is watched (#39).
  const frames = installFrames(ctx, { windows, host: () => appHost, lang: speech.current() });
  focusMoved = (id) => frames.focused(id);
  const inSight = (id: string) => surfaces.get(id) === undefined || surfaces.visible(id);
  const buffers = installBuffers(ctx, { focus: focusAny, inSight });
  const appTools = installAppTools(ctx, {
    opened: (id) => ctx.hasWindow?.(id) || surfaces.get(id) !== undefined || routing.owns(id),
    confirmClose: buffers.confirmAppClose,
    notify: notify.notify,
  });
  routing = connectViews(views, buffers);
  const broken = (key: string) =>
    notify.notify(brokenRecordNotice(key, options.start?.dataDir, say));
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
  // What a missing app is, and an official one's install on the person's press (ADR 0911).
  const needed = installNeeded(ctx, (input) => notify.notify(input));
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
  const reducedMotion = () => theme.state().reducedMotion;
  const startup = startStatus(ctx, statusLine, { say: notify.setBase, reducedMotion });

  let eris: ReturnType<typeof mirrorEris> | undefined;
  const ready = bridge.call("perm.query", {}).then(
    async () => {
      await Promise.all([hub.readInit(bridge), files.load(), preferences.load()]);
      // The core holds Eris's acts and checks her tasks as the person's settings say (ADR 0464, 0671).
      eris = mirrorEris(hub.settings, bridge);
      await Promise.all([commands.settled(), speech.loaded(), eris.synced]);
      startup.over(true);
      if (hub.initProblem) {
        notify.notify({
          caller: "desk",
          title: say("initNotInForce"),
          body: hub.initProblem,
          level: "warning",
        });
      }
    },
    () => startup.over(false),
  );
  const held = { root, windows, surfaces, shortcuts, display, buffers, frames };
  const { openSurface, closeSurface } = surfaceOpener({ ...held, focus: focusSurface });

  let apps: RuntimeApps | undefined;
  if (!options.apps) void ready.then(() => keysFile.start()).then(() => session.restore());
  if (options.apps) {
    const host = new AppHost(
      {
        bridge: appSettings(bridge, personalOf(hub, preferences)),
        win,
        language: speech.current,
        onLanguage: speech.onChange,
        retitle: retitler(surfaces, buffers.buffers, windows),
        open: openSurface,
        close: closeSurface,
        reload: (id, src) => frames.reload(id, src),
        frame: (id) => surfaces.frame(id),
        uncover,
        show: (id, visible) => {
          if (visible) uncover(id);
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
        listed: (all, missing) => hub.apply(all, missing),
        outcome: (id, ok) => start.outcome(id, ok),
        wake: (id) => frames.wake(id),
        // A role named in desk.roles is its provider's alone (ADR 0104).
        mayMount: (info) => mayMount(info, roles()),
        atStart: async (all) => {
          const away = await session.away();
          return startWindows(all, surfaces.returning(await session.shows()), away, sleep());
        },
      },
      options.apps,
    );
    appHost = host;
    hub.settings.onChange((keys) => {
      if (!keys.includes(ROLES_SETTING)) return;
      // A named app that slept is a part of the desk from now on.
      void host.reconcile().then(() => {
        for (const id of sleep().parts) host.wake(String(id));
      });
    });
    defineOpenApp({
      commands,
      bridge,
      say,
      launch: (id, waitForReady, mayEnable) => host.launch(id, { waitForReady, mayEnable }),
      focus: focusSurface,
      windowed: (info) => appWindowed(info, hub.policy.display, windows !== undefined),
      openWindow: anotherWindow(host, focusSurface, (id) => ctx.hasWindow?.(id) ?? false),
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
      // As those a session puts back, they leave the focus where it is while they load.
      open: (ids) => host.open([...(surfaces.returning(new Set(ids)) ?? [])]),
      another: (id, before, taken) => host.another(id, before, taken),
      keep: (id, surface) => keepState(host, id, surface),
      listed: () => hub.apps,
      onListed: (listener) => hub.onPolicy(() => listener()),
      onCheck: (listener) => host.checks.listen(listener),
      stores: host.stores,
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
    uncover,
    status: startup.status,
    dispose() {
      eris?.stop();
      appTools.dispose();
      settingsWindow.dispose();
      preferences.dispose();
      frames.dispose();
      routing.dispose();
      const policies = [speech, start, profiles, keysFile, folder, session, files, buffers];
      const looks = [display, customize, palette, aliases, keys, theme, notify];
      for (const policy of [about, inspect, needed, ...policies, ...looks]) policy.dispose();
      appHost?.stop();
      commands.dispose();
      offKeys();
      for (const id of surfaces.ids()) surfaces.close(id);
      root.replaceChildren();
    },
  };
}
