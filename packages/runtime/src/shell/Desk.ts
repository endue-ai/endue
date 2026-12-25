/**
 * The desk shell in two layers. The system layer holds the desk's own controls at fixed places
 * (profile switcher, desktops, agent bar); the mode layer holds what a profile lays out (Eris, the
 * rail, the bottom edge, surfaces) over the runtime (app surfaces, the status line). The runtime
 * is the one desk under both: its commands, keymap, settings, theme, profiles and session are the
 * shell's. The centre stays empty. Tab order follows the DOM:
 * profiles → desktops → agent bar → app surfaces → Eris → rail → bottom → surfaces → arrange
 * strip. The canvas map is the compositor's (#54).
 */
import type { BridgeClient } from "@endue-ai/bridge";
import type { AppHostOptions } from "../apps";
import { Attention, followAttention } from "../attention/state";
import { veilHud } from "../attention/veil";
import type { ShellBridge } from "../bridge/types";
import { mountBriefing } from "../briefing/mount";
import { mountCalls } from "../calls/mount";
import { type Clock, realClock } from "../clock";
import { mountDayMorning } from "../day/morning";
import { mountAbilities } from "../eris/abilities";
import { mountAccessOffer } from "../eris/access-offer";
import { mountAnswers } from "../eris/answers";
import { mountAsks } from "../eris/ask-mount";
import { mountBack } from "../eris/back";
import { mountBehind } from "../eris/behind";
import { type ErisHandle, mountEris } from "../eris/Eris";
import { mountFirstSetup } from "../eris/first-setup";
import { mountHalt } from "../eris/halt";
import { mountHelpers } from "../eris/helpers-panel";
import { HUD_SETTING } from "../eris/hud";
import { mountMarks } from "../eris/marks";
import { mountMeaningModel } from "../eris/meaning-model";
import { mountOutside } from "../eris/outside-threads";
import { followRoutineRuns } from "../eris/progress-mount";
import { mountProtocols } from "../eris/protocol-run";
import { mountSetupGuide } from "../eris/setup-guide";
import { mountSetupWalk } from "../eris/setup-walk";
import { mountSkills } from "../eris/skills";
import { mountSpeakUp } from "../eris/speak-up";
import { threadsOf } from "../eris/threads-mount";
import { mountUndo } from "../eris/undo";
import { mountErisAnswers } from "../eris-answer/mount";
import { mountErisCard } from "../eris-card/commands";
import { mountErisMake } from "../eris-make/commands";
import { mountFeed } from "../feed/speak";
import { mountFriends } from "../friends/mount";
import { runGesture } from "../gesture";
import { mountHands } from "../hands/hud";
import { detectPlatform, type Platform } from "../input";
import { mountIphone } from "../iphone/mount";
import { mountIslandCards } from "../islands/Islands";
import { mountKeeps } from "../keeps/mount";
import { stampWrites } from "../keeps/written";
import { mountMessenger } from "../messenger/mount";
import { mountMetrics } from "../metrics/mount";
import type { SurfacePages } from "../pages/types";
import { mountPhone } from "../phone/mount";
import type { FileFilter } from "../policies/files-open";
import { followLanguage, osLanguage } from "../policies/language";
import { mountPromises } from "../promise/mount";
import { installProposals } from "../propose/install";
import { createRuntime, type Runtime } from "../runtime";
import { mountSeen } from "../seen/mount";
import type { StartInfo } from "../start";
import { mountSubtitles } from "../subtitles/mount";
import { appWindows } from "../surface/host";
import { wakePlaced } from "../surface/placed";
import { mountSurfaces } from "../surface/Surface";
import { windowDocs } from "../surface/window-docs";
import type { WindowPages } from "../surface/window-pages";
import { defineSweepCommands } from "../sweep/commands";
import { scaleOf } from "../sweep/group";
import { mountSweep } from "../sweep/Sweep";
import { loadDirectory } from "../system/agents";
import { loadEndue, watchEndue } from "../system/endue";
import { defineEndueCommands } from "../system/endue-commands";
import { mountSystemLayer } from "../system/layer";
import { defineLocalAgentCommands } from "../system/local-agent-commands";
import { loadLocalAgents, watchLocalAgents } from "../system/local-agents";
import { timed } from "../timing";
import { mountWallpaper } from "../wallpaper/wallpaper";
import { heldWindows, noWindowManager, type WindowManagerHost } from "../wm/host";
import type { Rect } from "../wm/types";
import { mountWork } from "../work/mount";
import { layoutOf } from "./actions";
import { mountAgentFloats } from "./agent-floats";
import { mountAgentLinks } from "./agent-links";
import { appIconsFrom } from "./app-icons";
import { mountAway } from "./away";
import { mountBottom } from "./Bottom";
import { mountBloom } from "./bloom";
import { defineCommands, dismiss } from "./commands";
import type { ShellCtx } from "./context";
import { type Lang, t } from "./copy";
import { defineDeskView } from "./desk-view";
import { h, listen } from "./dom";
import { mountEdges } from "./edges";
import { keepShell, syncProfiles } from "./link";
import { mountNames } from "./names";
import { mountPan } from "./Pan";
import { paneViews } from "./panes";
import { mountRail } from "./Rail";
import { byRole } from "./roles";
import { type DeskState, emptyState, Store } from "./state";
import { mountTaskPanel } from "./task-panel";
import { Ticker } from "./ticker";
import { isFollowing, showApp, takeAndFollow } from "./windows";

export interface DeskOptions {
  root: HTMLElement;
  /** What the shell itself needs from the host: audio, the brain's voice, the agent directory. */
  bridge: ShellBridge;
  /** The core, as the runtime reaches it: commands, apps, init.yaml, the store. */
  core: BridgeClient;
  /** Where app files are served from; the runtime mounts the enabled UI apps (the palette). */
  apps: AppHostOptions;
  /** Native hosts may pick a file; cancellation leaves the desk unchanged. */
  pickFile?: (filter?: FileFilter) => Promise<string | null>;
  /** The host's name for a file, links followed and home as `~`, so one file is one buffer. */
  realPath?: (path: string) => Promise<string>;
  /** Let the native host reveal a shared picker opened by a background command. */
  onSurfaceShown?(id: string): void;
  clock?: Clock;
  lang?: Lang;
  /** "Mod" is ⌘ on mac and Ctrl elsewhere; detected from the browser unless given. */
  platform?: Platform;
  /** Wall-clock time at clock 0, for "started 4 minutes ago" (default: now). */
  epoch?: number;
  /** State to start from over the empty desk: the dev page and the fixtures seed the sample desk. */
  seed?: Partial<DeskState>;
  /** What the host found at start: safe mode and the state files kept broken (ADR 0061). */
  start?: StartInfo;
  /** Start the desk again without safe mode ("Start normally"); only a native host can. */
  relaunch?: () => void | Promise<void>;
  /**
   * The window manager (crates/desk-wm, #83): it holds the windows, the panes, the desktops, the
   * drawer and the pan, takes every change as an edit and publishes the desk, runs the gestures
   * and window commands and keeps the live budget. The CEF shell's compositor in the app (ADR 0153);
   * the same window manager as WebAssembly on a desk without it (`wm/local.ts`, the runtime's tests
   * and fixture pages). Without one the desk holds no window.
   */
  windowManager?: WindowManagerHost;
  /**
   * How the runtime reaches each app surface's page: in the app a browser of its own the
   * compositor draws (`remotePages`, ADR 0160); without it, frames of this page.
   */
  pages?: SurfacePages;
  /**
   * Where each window's section lies: in the app a page of the window's own, which the compositor
   * draws from a texture of its own (ADR 0201); without it, this page.
   */
  windowPages?: (layer: HTMLElement) => WindowPages;
}

export interface Desk {
  store: Store;
  ticker: Ticker;
  eris: ErisHandle;
  runtime: Runtime;
  /** Reading the room (ADR 0630): whether her marks may show now, for the host's own drawing. */
  attention: Attention;
  /** Resolves once the apps, the profile, the saved session and the agent directory are in. */
  ready: Promise<void>;
  /** Read the agent directory again. */
  refresh(): Promise<void>;
  /** Lay window `id` out at `rect` while the host's gesture holds it; `null` lets it go. */
  hold(id: string | null, rect?: Rect): void;
  dispose(): void;
}

export function mountDesk(options: DeskOptions): Desk {
  const clock = options.clock ?? realClock();
  const ticker = new Ticker(clock);
  const epoch = options.epoch ?? Date.now();
  // The OS's language, which desk.language's `system` follows (ADR 0250).
  const system = options.lang ?? options.seed?.lang ?? osLanguage();
  const store = new Store({ ...emptyState(system), ...options.seed });
  const platform = options.platform ?? detectPlatform();
  const root = options.root;
  root.classList.add("shell");
  root.replaceChildren();

  const pending: ShellCtx["eris"] = {
    say: () => undefined,
    setState: () => undefined,
  };
  const wm = options.windowManager ?? noWindowManager();
  const windows = appWindows(
    store,
    () => wm,
    // Not while the page follows a desk it was told: that asks the window manager for nothing.
    (id) => (isFollowing(ctx) ? undefined : showApp(ctx, id)),
  );
  // Reading the room (ADR 0630): the core's attention state, and her HUD hidden while it says so;
  // a brief line on it, as what came up while the person was away (ADR 0631).
  const attention = new Attention();
  const hud =
    options.bridge.hud &&
    veilHud(options.bridge.hud, attention, {
      allowed: () => ctx.runtime?.settings.get<unknown>(HUD_SETTING) !== false,
      lang: () => store.get().lang,
    });
  // The start's end, for the parts that wait for it (`ShellCtx.started`); `ready` below ends it.
  let start = () => {};
  const started = new Promise<void>((done) => {
    start = done;
  });
  // The runtime is created below; nothing reads it before then.
  const ctx: ShellCtx = {
    store,
    // Each shell storage write is stamped, for What Eris keeps (ADR 0667).
    bridge: {
      ...options.bridge,
      ...(hud ? { hud } : {}),
      storage: stampWrites(options.bridge.storage, () => ctx.wall()),
    },
    attention,
    started,
    ...(hud ? { brief: (line: string) => void hud.brief(line) } : {}),
    windows,
    runtime: undefined as unknown as Runtime,
    now: () => ticker.now(),
    ticker,
    tr: (key, vars) => t(store.get().lang, key, vars),
    reduced: () => ctx.runtime.theme().reducedMotion,
    wall: () => epoch + ticker.now(),
    platform,
    keyOf: (command) => ctx.runtime.keymap.keysFor(command)[0],
    wm,
    held: heldWindows(),
    ...(options.pickFile ? { pickFile: () => options.pickFile?.() ?? Promise.resolve(null) } : {}),
    // A window's place on the desk: where the gesture holds it, else where the desk draws it.
    pages: windowDocs(
      (id) => ctx.held.rect(id) ?? store.get().wm.front.find((w) => w.id === id)?.rect,
      (id) => scaleOf(store.get(), id),
    ),
    eris: {
      say: (text, words) => pending.say(text, words),
      fail: (text, reason) => pending.fail?.(text, reason),
      setState: (s) => pending.setState(s),
      talk: () => pending.talk?.(),
      keep: () => pending.keep?.(),
      turn: (line, about) => pending.turn?.(line, about),
    },
  };

  // Every desk the window manager publishes is the store's, whole, and the page's focus follows
  // the window it has in use (ADR 0230).
  wm.connect((published) => takeAndFollow(ctx, published));
  // A seeded drawer (the dev page's and the fixtures' sample desk) is the window manager's too.
  const seeded = options.seed?.drawer;
  if (seeded?.length) {
    void wm.edit([{ op: "drawer", items: seeded.map((d) => ({ ...d, at: Math.round(d.at) })) }]);
  }

  const glow = h("div", { class: "shell-glow", "aria-hidden": "true" });
  const modeLayer = h("div", { class: "layer layer-mode", "data-layer": "mode" });
  const deskRoot = h("div", { class: "layer-desk" });
  modeLayer.append(deskRoot);
  const doc = root.ownerDocument;
  ctx.runtime = createRuntime({
    root: deskRoot,
    bridge: options.core,
    ...(options.bridge.hearing ? { hearing: options.bridge.hearing } : {}),
    clock,
    platform,
    language: system,
    apps: options.apps,
    pickFile: options.pickFile,
    ...(options.realPath ? { realPath: options.realPath } : {}),
    onSurfaceShown: options.onSurfaceShown,
    ...(options.start ? { start: options.start } : {}),
    ...(options.relaunch ? { relaunch: options.relaunch } : {}),
    themeRoot: doc.documentElement,
    views: paneViews(ctx),
    // One window manager: the apps' centre and floating surfaces are the shell's windows.
    windows,
    ...(options.pages ? { pages: options.pages } : {}),
  });
  const { runtime } = ctx;
  appIconsFrom(() => runtime.apps?.listed?.() ?? []);

  root.append(glow);
  const parts = [mountWallpaper(root, ctx), mountSystemLayer(root, ctx, options.start?.safe)];
  root.append(modeLayer);
  const eris = mountEris(modeLayer, ctx, () => layoutOf(store.get()).eris);
  pending.say = eris.say;
  pending.fail = eris.fail;
  pending.talk = eris.talk;
  pending.keep = eris.keep;
  pending.turn = eris.turn;
  pending.setState = eris.setState;
  // The agents called up float beside her, and each at work links to what it looks at (ADR 0460).
  parts.push(mountAgentFloats(modeLayer, ctx), mountAgentLinks(root, ctx));
  // The windows her work opens gather in islands beside the person's, a card each (ADR 0800).
  parts.push(mountIslandCards(root, modeLayer, ctx));
  parts.push(mountPan(root, ctx));
  // Cmd+drag on the empty desk: Pan, Arrange, Ask Eris or Select (ADR 0296).
  parts.push(mountSweep(root, ctx), defineSweepCommands(root, ctx));
  // The rail and the bottom edge fill their roles until desk.roles names another provider (ADR 0104).
  const settings = ctx.runtime.settings;
  parts.push(
    // Eris's task panel slides in beside the rail, which moves over for it (ADR 0729).
    byRole(modeLayer, "role:rail", settings, (at) => {
      const offRail = mountRail(at, ctx, options.core);
      const offTasks = mountTaskPanel(at, ctx);
      return () => {
        offTasks();
        offRail();
      };
    }),
    byRole(modeLayer, "role:dock", settings, (at) => mountBottom(at, ctx, options.core)),
    // The canvas map under the right rail is the compositor's (#54, ADR 0161).
    mountSurfaces(modeLayer, ctx, options.windowPages),
  );

  // A window that fills the app sends the desk's chrome past its edges (ADR 0221); on them, each
  // thing keeps one place (ADR 0816), and a new desk's first week names their buttons (ADR 0817).
  parts.push(mountAway(root, ctx), mountEdges(root, settings), mountNames(root, ctx, options.core));
  // A press on Eris's island over another app opens the desk from where she stood (ADR 0832).
  parts.push(mountBloom(root, ctx.bridge.hud, () => ctx.reduced()));
  // desk.language chosen while the desk runs: the shell's words follow at once.
  // The page says it too, for screen readers and @endue-ai/ui's own words (DS-25).
  parts.push(
    followLanguage(runtime.settings, system, (lang) => {
      store.set({ lang });
      document.documentElement.lang = lang;
    }),
  );

  // An app that started asleep (ADR 0070) wakes when a window of the desktop in front places it.
  const placed = wakePlaced(ctx);
  const restored = keepShell(ctx, placed);
  // She opens the day and closes it, with a card at the top of the desk (ADR 0626).
  const briefing = mountBriefing(ctx, options.core, { root });
  const offs = [
    defineCommands(ctx),
    // Eris sees the windows (ADR 0109): desk.windows.list answers what the composer sends.
    defineDeskView(ctx),
    // The agent programs on this computer (ADR 0110): the agent bar lists them, and their
    // desk.agents.* commands are Eris's tools.
    defineLocalAgentCommands(ctx),
    mountHelpers(modeLayer, ctx),
    // What the desk tells of the person, as the core reads the room (ADR 0630).
    followAttention(attention, options.core),
    // Her questions to an open phone page, and her lines there while the person is away (ADR 0646).
    mountPhone(ctx, options.core),
    // What the person writes to their own bot from away, done here (ADR 0960).
    mountMessenger(ctx, options.core),
    // Friends' Erises: an appointment made between the two, once both people say yes (ADR 0963).
    mountFriends(ctx, options.core),
    // Telephone calls she makes for the person, once they said yes to each (ADR 0966).
    mountCalls(ctx, options.core),
    () => hud?.dispose(),
    // She speaks up as the profile says, and stands heads-up while something waits (ADR 0502).
    mountSpeakUp(ctx, options.core, {
      ready: runtime.apps?.ready ?? runtime.ready,
      briefingDue: briefing.due,
    }),
    // She tells what matters before she is asked, when the moment allows it (ADR 0625).
    mountFeed(ctx, options.core),
    // Each morning the Today card comes first, read from the person's own sources (ADR 0813).
    mountDayMorning(ctx),
    // She keeps promises: reminders, timers and tell-me-when, said as the room allows (ADR 0650).
    mountPromises(ctx, options.core),
    // What the person paid for on their iPhone: placed, and when it arrives (ADR 0954).
    mountIphone(ctx, options.core),
    // Live subtitles of a call or video for the person, and her summary after (ADR 0850).
    mountSubtitles(ctx, options.core),
    // "Stop everything" and "resume" (JV-10): what the core stopped, said and noticed.
    mountHalt(ctx, options.core),
    // "Undo that", "redo", "what did you just do?" (JV-19): her last request, as one group.
    mountUndo(ctx, options.core),
    // Her teaching marks that stay on the screen, counted and cleared on "지워" (ADR 0787).
    mountMarks(ctx, options.core),
    // Her work in an app behind the person's, for her HUD and her answer's pause (ADR 0830).
    mountBehind(ctx.store, options.core, ctx.ticker),
    // Her answers on the screen only, when the person chose text (ADR 0788).
    mountAnswers(ctx),
    // The routine runs the person started get progress lines too (ADR 0670).
    followRoutineRuns(ctx, options.core),
    // How she does, counted on this computer, and what Settings reads of it (ADR 0666).
    mountMetrics(ctx),
    // Everything she keeps about the person, to read and erase (ADR 0667).
    mountKeeps(ctx, options.core),
    // The model that finds what she remembers by its meaning, once there is enough (ADR 0994).
    mountMeaningModel(ctx, options.core),
    // What was on screen, found, forgotten and gone back to, while the person keeps it (ADR 0852).
    mountSeen(ctx, options.core),
    // The folder she works in: what the talk line shows of it and the panel's commands (ADR 0892).
    mountWork(ctx, options.core),
    // What the system lets her use, for Settings and "뭐 할 수 있어?" (ADR 0643).
    mountAbilities(ctx, options.core),
    // A line that needed a permission that is off: one offer a day to open it (ADR 0644).
    mountAccessOffer(ctx, options.core),
    // "Eris 설정": a walk through the permissions that are off, offered once (ADR 0644).
    mountSetupWalk(ctx, options.core),
    // After the first run, the walk through the permissions that goes on by itself (ADR 0813).
    mountSetupGuide(ctx, options.core, { ready: runtime.apps?.ready ?? runtime.ready }),
    // The first run's "Start as suggested": what is here, and one press for it (ADR 0809).
    mountFirstSetup(ctx, options.core),
    // Back at the desk: one card of what happened while away, and "continue" (ADR 0812).
    mountBack(ctx, options.core, { ready: runtime.apps?.ready ?? runtime.ready }),
    briefing.dispose,
    // What waits for the person's word she asks, and hears the answer in words (ADR 0621).
    mountAsks(ctx, options.core),
    // The person's phrases for runs of steps, taught in words or in Settings (ADR 0622).
    mountProtocols(ctx, options.core),
    // Skills: a task shown once ("watch this"), or a way of hers that worked, kept (ADR 0851).
    mountSkills(modeLayer, ctx, options.core),
    // Her answers drop from her seat as something to see, paged back, dragged out to windows of
    // their own (ADR 0875); her cards fill them, and are kept as views when asked (ADR 0637).
    mountErisAnswers(modeLayer, ctx),
    mountErisCard(ctx, options.core),
    // Apps and sketches she makes with the desk's own tools, whatever brain answers (ADR 0807).
    mountErisMake(ctx, options.core),
    // The threads of her work: one per place each of her tasks goes to (ADR 0760).
    threadsOf(ctx, root),
    // Those that leave the desk, which the shell draws on over other apps (ADR 0790).
    mountOutside(ctx, options.bridge.threads, root),
    watchLocalAgents(ctx),
    defineEndueCommands(ctx),
    // Signing in or out swaps the agent bar between endue's agents and the directory (ADR 0129).
    watchEndue(ctx),
    // desk.propose: Eris makes views, profiles and key bindings from a sentence and says what she
    // made (ADR 0073). Its provenance takes the wall clock (Date.now), not the frame loop's time;
    // the card for profiles and keys sits over the whole shell.
    installProposals({
      bridge: options.core,
      commands: runtime.commands,
      notify: (input) => runtime.notify(input),
      profile: () => runtime.profiles.active(),
      eris: ctx.eris,
      desk: { host: root, settings: runtime.settings, policy: () => runtime.policy(), platform },
      language: () => store.get().lang,
    }),
    syncProfiles(ctx),
    // Hand gestures in front of the camera, while desk.hands.enabled is on (ADR 0510), with what
    // the camera reads at the bottom right and a toast for each gesture.
    options.bridge.hands
      ? mountHands(modeLayer, {
          host: options.bridge.hands,
          settings: runtime.settings,
          run: (id, args) => runGesture(runtime, id, args),
          notify: (input) => runtime.notify(input),
          language: () => store.get().lang,
          title: (id) => runtime.commands.list().find((c) => c.id === id)?.title,
        })
      : () => {},
    restored.off,
    placed.off,
    runtime.onQuit(() => dismiss(ctx)),
    listen(doc, "pointerdown", (e) => {
      const target = e.target as Element | null;
      if (!target?.closest(".popover, .dialog, [aria-expanded], .composer")) {
        if (store.get().popover) store.set({ popover: null });
      }
    }),
  ];

  // The local agents come in at once and on their own: reading their sessions never holds the
  // desk's start, and the start never holds them (a saved file whose app waits on a permission
  // prompt holds the session's restore). refresh reads them again with the agent directory. The
  // person's endue agents and spaces never hold the start either: endue AI may be slow to answer.
  void loadLocalAgents(ctx);
  const refresh = () => {
    void loadLocalAgents(ctx);
    void loadEndue(ctx);
    return loadDirectory(ctx);
  };
  // The avatar's menu shows the brain the core has; a host without one leaves it offline.
  const brain = options.bridge.brain.status().then(
    (status) => store.set({ brain: status }),
    () => undefined,
  );
  const ready = (runtime.apps?.ready ?? runtime.ready)
    .then(() => restored.done())
    .then(() => placed.now())
    .then(() => timed("agent directory", refresh))
    .then(() => brain)
    .then(() => runtime.commands.settled());
  void ready.then(start, start);

  return {
    store,
    ticker,
    eris,
    runtime,
    attention,
    ready,
    refresh,
    hold: (id, rect) => ctx.held.hold(id, rect),
    dispose() {
      for (const off of offs) off();
      for (const off of parts) off();
      eris.dispose();
      runtime.dispose();
      ticker.dispose();
      glow.remove();
      modeLayer.remove();
      root.classList.remove("shell");
    },
  };
}
