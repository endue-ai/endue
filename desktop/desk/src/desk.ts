// Bootstrap: mount the desk shell on the Rust core through the CEF shell's bridge. The runtime
// under it hosts the core's UI apps; the shell reaches the brain and its agent directory through
// the core.

import { BridgeClient } from "@endue-ai/bridge";
import {
  deskAppUrl,
  mapWidthOf,
  mountDesk,
  type Published,
  phase,
  popupOpener,
  realClock,
  remotePages,
  type WindowPages,
  windowPages,
} from "@endue-ai/runtime";
import { nativeHearing } from "./eris-hearing";
import { firstRunVoice, nativeVoice } from "./eris-voice";
import "@endue-ai/runtime/desk.css";
import "@endue-ai/runtime/shell.css";
import { startCompositorDesk } from "./compositor-desk";
import { startCompositorFocus } from "./compositor-focus";
import { startCompositorKeys } from "./compositor-keys";
import { shellSurfaces } from "./compositor-surfaces";
import { cardCommand, type HeldPayload, type RunPayload, wmSeam } from "./compositor-wm";
import "./compositor.css";
import { installCliCommand } from "./cli-command";
import { reportCrashes, showLastCrash } from "./crashes";
import { installEditCommands } from "./edit-commands";
import "./crashes.css";
import { installFrameSignals } from "./frame-signals";
import { adapter, invoke, listen } from "./host";
import { followLogin } from "./login";
import { pickNativeFile, realNativePath } from "./native-files";
import { installOpenedFiles } from "./open-files";
import { openLink } from "./open-links";
import { sendLanguageToPalette } from "./palette-language";
import { sendThemeToPalette } from "./palette-theme";
import { installQuit } from "./quit";
import { shellBridge } from "./shell-bridge";
import { hudHost } from "./shell-hud";
import { threadsHost } from "./shell-threads";
import { readStart, relauncher } from "./start";
import { nextPaint, reportStartup } from "./startup";
import { followSystemNotices } from "./system-notices";
import { installUpdates, NOTIFIED, ROW } from "./updates";
import { words } from "./words";

// The shell window's uncaught errors become local crash reports once the desk is ready (#322, #566).
let deskReady = () => {};
const reportsStart = new Promise<void>((resolve) => {
  deskReady = resolve;
});
const stopCrashReports = reportCrashes(
  window,
  (command, args) => invoke(command, args),
  reportsStart,
);
window.addEventListener("pagehide", stopCrashReports, { once: true });

// Start-up phases for the app's trace (DESK_TRACE=1): from the page's time origin to this code.
const booted = performance.now();
phase("webview load", 0, booted);

const root = document.getElementById("desk");
if (!root) throw new Error("index.html has no #desk element");

// The CEF shell serves `desk-app-surface://` on every OS. Each app surface loads on a host of its
// own (#36).
const appUrl = deskAppUrl(false);

const core = new BridgeClient(adapter());
// Safe mode and the state files kept broken (ADR 0061), known before the shell mounts.
const start = await readStart(invoke);
// The OS's language, which desk.language's `system` reads as; what the desk speaks is the store's.
const lang = start.systemLanguage;
// The CEF shell's compositor draws the windows from desk-wm, which holds them, drags, resizes,
// snaps and pans them on the compositor's input and keeps the live budget (#52, #81, #80, #83); it
// is the only desk.
const seam = wmSeam(
  (command, args) => void invoke(command, args).catch(() => undefined),
  (command, args) => invoke(command, args),
);
// Every app surface's page is a browser of its own the compositor draws (ADR 0160): the runtime
// keeps only its place here, and the shell carries the app host's messages to it and back.
// A Tab into a window's app asks the window manager for its window (ADR 0230).
const pages = remotePages(window, shellSurfaces(), (id) => void desk.runtime.focusSurface(id));
// Each window lies in a page of its own, which the compositor draws from a texture of its own (ADR
// 0201): no window's picture is cut out of this page's, so a move repaints nothing.
let ownPages: WindowPages | undefined;
// Shell parts choose their renderer when they mount.
document.documentElement.classList.add("desk-compositor");
const bridge = shellBridge(core);
const desk = mountDesk({
  windowManager: seam.host,
  pages,
  windowPages: (layer) => {
    // One at a time, 50 ms apart: no burst of browsers over the apps' first frames (#157).
    ownPages = windowPages(document, layer, popupOpener(window), { spacing: 50 });
    return ownPages;
  },
  root,
  bridge: {
    ...bridge,
    hud: hudHost(),
    threads: threadsHost(),
    // macOS hears with its own recogniser; elsewhere Eris's hearing model is asked for (ADR 0546).
    // Her local and system voices play through the desk's own output, so she can be cut in on
    // there too (ADR 0759).
    ...(navigator.userAgent.includes("Macintosh")
      ? { voice: nativeVoice(bridge.audio.out) }
      : { hearing: nativeHearing() }),
  },
  core,
  // Native apps draw only through the compositor (#59), which is the desk (#83).
  apps: { url: appUrl, native: true },
  clock: realClock(),
  platform: navigator.userAgent.includes("Macintosh") ? "mac" : "other",
  lang,
  pickFile: pickNativeFile,
  realPath: realNativePath,
  start,
  relaunch: relauncher(invoke),
  onSurfaceShown: (id) => {
    if (id === "desk.palette") void invoke("palette_reveal_main");
  },
});
const spoken = () => desk.store.get().lang;
if (navigator.userAgent.includes("Macintosh")) {
  window.addEventListener("pagehide", firstRunVoice(desk.runtime.commands, spoken), { once: true });
}
void desk.runtime.ready.then(() => phase("desk mount", booted));

// Files opened from the OS (the command line, Finder, the Dock) and files dragged in from it and
// dropped where no app takes them (the compositor's broker, #56): one queue, drained in order.
const disposeOpened = installOpenedFiles({
  ready: desk.ready,
  commands: desk.runtime.commands,
  // endue:// links, queued in their place among the files (#310).
  link: (entry) =>
    openLink(
      {
        commands: desk.runtime.commands,
        notify: (n) => desk.runtime.notify(n),
        lang: spoken(),
        appOn: async (id) => {
          const scope = { permission: "app:manage" } as const;
          const { apps } = await core.call("app.list", { scope });
          return apps.find((p) => p.id === id)?.enabled;
        },
      },
      entry,
    ),
  report: (error) =>
    desk.runtime.notify({
      caller: "desk",
      title: words(spoken(), "desk.notice.openFileFailed"),
      body: error instanceof Error ? error.message : String(error),
      level: "error",
    }),
});
window.addEventListener("pagehide", disposeOpened, { once: true });

// The person quits (the menu, the tray, the Dock, an update's restart): unsaved changes are asked
// about here first, and the shell quits on the answer (#163).
const disposeQuit = installQuit({
  buffers: desk.runtime.buffers,
  listen: (event, handler) => listen(event, handler),
  answer: (answer) => invoke("desk_quit", { answer }),
  report: (error) =>
    desk.runtime.notify({
      caller: "desk",
      title: words(spoken(), "desk.notice.quitFailed"),
      body: error instanceof Error ? error.message : String(error),
      level: "error",
    }),
});
window.addEventListener("pagehide", disposeQuit, { once: true });

// Start at login (#237): the shell registers the desk with the OS as desk.login.start says.
void desk.ready.then(() => {
  const stopLogin = followLogin({
    settings: desk.runtime.settings,
    tell: (start) => invoke("desk_login", { start }),
    report: (error) => console.error("desk_login:", error),
  });
  window.addEventListener("pagehide", stopLogin, { once: true });
});

// The OS's notifications while endue is out of sight (#306): every notice that shows goes to the
// shell, which posts it when the desk is not in front; a click on one comes back here.
void desk.ready.then(() => {
  const stopNotices = followSystemNotices({
    settings: desk.runtime.settings,
    notices: desk.runtime.notices,
    post: (post) => invoke("desk_notice_post", { ...post }),
    listen: (handler) => listen("notice://activated", ({ payload }) => handler(payload)),
    report: (error) => console.error("desk_notice_post:", error),
  });
  window.addEventListener("pagehide", stopNotices, { once: true });
});

// The page reports what only it knows (ADR 0151); the CEF shell answers with the windows that keep
// a live frame, which the runtime carries out, and with each desk desk-wm publishes, which the
// runtime takes whole (ADR 0153, #83). Its input (#56) decides by the keymap whose a key is, and
// follows the focus this page moves.
const stopDesk = startCompositorDesk(
  window,
  desk,
  pages,
  (report) => {
    void invoke("compositor_desk", report as unknown as Record<string, unknown>);
  },
  seam.state,
);
// What the compositor says changes what the page reports: it looks on every frame again (ADR 0164).
const offLive = listen<{ live?: string[] }>("desk://compositor-live", ({ payload }) => {
  if (Array.isArray(payload?.live)) seam.live(payload.live);
  stopDesk.wake();
});
const offWm = listen<Published>("desk://compositor-wm", ({ payload }) => {
  if (payload && typeof payload.rev === "number" && payload.desk) seam.took(payload);
  stopDesk.wake();
});
const offHeld = listen<HeldPayload>("desk://compositor-held", ({ payload }) => {
  if (payload) seam.held(payload, desk);
  stopDesk.wake();
});
const offRun = listen<RunPayload>("desk://compositor-run", ({ payload }) => {
  const run = payload && cardCommand(payload);
  if (run) void desk.runtime.commands.run(run.command, run.args).catch(() => undefined);
});
// The person folded the canvas map the compositor draws, opened it or resized it (ADR 0273): the
// session keeps that, and the strip under the map follows its width.
const offMap = listen<{ folded?: unknown; width?: unknown }>(
  "desk://compositor-map",
  ({ payload }) => {
    if (typeof payload?.folded === "boolean") desk.store.set({ mapFolded: payload.folded });
    const width = mapWidthOf(payload?.width);
    if (width !== null) desk.store.set({ mapWidth: width });
    stopDesk.wake();
  },
);
// The pointer came to an edge of the app, or left one, over a window's page: the chrome a
// filled window sent away comes back there (ADR 0221).
const EDGES = ["left", "right", "top", "bottom"] as const;
const offEdge = listen<{ edges?: unknown }>("desk://compositor-edge", ({ payload }) => {
  const said = Array.isArray(payload?.edges) ? payload.edges : [];
  desk.store.set({ edges: EDGES.filter((edge) => said.includes(edge)) });
});
const keys = {
  platform: desk.runtime.shortcuts.platform,
  keymap: desk.runtime.keymap,
  commands: desk.runtime.commands,
  settings: desk.runtime.settings,
};
const stopKeys = startCompositorKeys(keys, (report) => {
  void invoke("compositor_keys", report as unknown as Record<string, unknown>);
});
const focus = startCompositorFocus(window, ({ surface, own }, answer) => {
  void invoke("compositor_focus", { surface, own, answer });
});
// What is typed after a key the desk runs waits until the page says where it left the keys.
const offRuns = desk.runtime.keymap.onRun((done) => focus.ran(done));
// Each window's own page says where its focus rests too, and answers the presses on it (ADR 0201).
const offPageFocus = ownPages?.watch((id, own) => focus.watch(own, id)) ?? (() => {});
const stopCompositor = () => {
  const offs = [stopDesk, stopKeys, offRuns, offPageFocus, focus.stop, () => pages.dispose()];
  for (const off of offs) off();
  for (const listening of [offLive, offWm, offHeld, offRun, offMap, offEdge])
    void listening.then((off) => off());
};
window.addEventListener("pagehide", stopCompositor, { once: true });

// An app frame whose renderer died (#44), or whose page the shell loaded again by itself (#378):
// the CEF shell names its app, and the runtime's frames take it from there.
const offFrameSignals = installFrameSignals(desk.runtime.frames);
window.addEventListener("pagehide", offFrameSignals, { once: true });

// The Edit menu as desk.edit.* commands, for any key a person binds to them (ADR 0296).
const disposeEdit = installEditCommands(desk.runtime.commands, invoke, spoken);
window.addEventListener("pagehide", disposeEdit, { once: true });

// desk.cli.install: the endue command this package carries, on PATH when the person asks (ADR 0446).
const disposeCli = installCliCommand({
  lang,
  settings: desk.runtime.settings,
  commands: desk.runtime.commands,
  notify: (input) => desk.runtime.notify(input),
  invoke: (command, args) => invoke(command, args),
});
window.addEventListener("pagehide", disposeCli, { once: true });

// The desk's own updates: a row in the rail's attention list and the desk.update.* commands.
const disposeUpdates = installUpdates({
  core,
  ready: desk.ready,
  language: desk.store,
  show: (row) =>
    desk.store.set((s) => ({
      attention: [...s.attention.filter((a) => a.id !== ROW), ...(row ? [row] : [])],
    })),
  commands: desk.runtime.commands,
  notify: (input) => desk.runtime.notify(input),
  memory: {
    get: () => localStorage.getItem(NOTIFIED),
    set: (version) => localStorage.setItem(NOTIFIED, version),
  },
});
window.addEventListener("pagehide", disposeUpdates, { once: true });

await desk.ready;
deskReady();
const ready = performance.now();
const painted = nextPaint();
// The native palette window has no runtime of its own: it follows the theme in force here (TH-08)
// and the language.
for (const stop of [sendThemeToPalette(desk.runtime), sendLanguageToPalette(desk.store)])
  window.addEventListener("pagehide", stop, { once: true });
// The ready line; the answer says whether the app keeps a start-up trace to report to.
const tracing = await invoke<boolean>("desk_ready", { status: desk.runtime.status() });
// Last time's crash, once: a card with the report, kept on this computer (#322).
void showLastCrash(
  document.body,
  (command, args) => invoke(command, args),
  (text) => navigator.clipboard.writeText(text),
  spoken(),
);
void reportStartup({
  tracing,
  ready,
  painted,
  send: (phases) => invoke("desk_trace", { origin: performance.timeOrigin, phases }),
});
