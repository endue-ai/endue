export { appLabel, deskAppUrl, surfaceHost } from "./app-origins";
export { AppHost, type AppHostDeps, type AppHostOptions } from "./apps";
export { spreadCopy } from "./arrange/copy";
export { showsOverApps } from "./attention/state";
export { type BrowserBridge, browserBridge, type Envelope } from "./bridge/browser";
export {
  type BrowserCore,
  browserCore,
  type CoreStore,
  localStore,
  memoryStore,
} from "./bridge/core";
export type {
  AccountStatus,
  AudioLevels,
  Bands,
  BrainStatus,
  BrainStep,
  BrainTurnHooks,
  LocalAgentEvent,
  LocalAgentsBridge,
  LocalAsk,
  LocalSessionQuery,
  ShellBridge,
  StudioLine,
  StudioShellBridge,
  StudioSideBridge,
  StudioThreadBridge,
} from "./bridge/types";
export { type Clock, ManualClock, realClock, type Tween, tween } from "./clock";
export type { CloudHeard, CloudSpoken, CloudVoiceHost } from "./eris/cloud-voice";
export type { HudAct, HudHost, HudView } from "./eris/hud";
export type { ErisVoiceHost, VoiceStatus } from "./eris/local-voice";
export type { OutsideEnd, OutsideHost, OutsideReport, OutsideThread } from "./eris/outside-threads";
export { intensityOf, movesAt } from "./eris/threads-settings";
export type { VoiceOutHost, VoicePlayed } from "./eris/voice-out";
export { type Piece, pipedLine } from "./eris/voice-piped";
export type { HandsHost } from "./hands/types";
export { comboOf, type KeyLike, type Platform, ShortcutRouter } from "./input";
export type { Mode } from "./modes/types";
// Notices as desk.notify shows them (durations by level, do not disturb).
export {
  DEFAULT_NOTIFY,
  type Notice,
  Notifications,
  type NotifySettings,
  noticeText,
} from "./notify";
export { framePages } from "./pages/frames";
export {
  type RemotePages,
  type RemoteSurface,
  remotePages,
  type SurfaceTransport,
  surfaceHostOf,
} from "./pages/remote";
export type { SurfacePages } from "./pages/types";
export type { FileFilter } from "./policies/files-open";
export {
  createRuntime,
  type Runtime,
  type RuntimeApps,
  type RuntimeOptions,
  type RuntimeProfiles,
} from "./runtime";
export type { SettingsLanguage } from "./settings-ui/copy";
export type { SettingsSection } from "./settings-ui/panels";
export { checkedWhen } from "./settings-ui/version";
export type { SettingsWindow } from "./settings-ui/window";
export { appIcon, appIconsFrom, viewIcon } from "./shell/app-icons";
export { type Desk, type DeskOptions, mountDesk } from "./shell/Desk";
export { iconPath } from "./shell/icons";
export { mapWidthOf } from "./shell/MapStrip";
export { viewTitles } from "./shell/titles";
export { viewIcons } from "./shell/view-icons";
export type { BrokenStateFile, StartInfo } from "./start";
export {
  type Opener,
  PAGE_NAME,
  popupOpener,
  type WindowPages,
  windowPages,
} from "./surface/window-pages";
export { SurfaceHost, type SurfaceSpec } from "./surfaces";
export { applyTheme } from "./theme";
export { PHASE_PREFIX, type Phase, phase, phases, timed } from "./timing";
export type { HostViews } from "./views";
export {
  answers,
  type Grab,
  heldWindows,
  noWindowManager,
  type OutAsk,
  type OutFrame,
  type WindowManagerHost,
  type WindowOp,
} from "./wm/host";
export { type LocalWindowManager, localWindowManager } from "./wm/local";
export type { Edit, Published, Told, WmDesk, WmView } from "./wm/types";

export const NAME = "@endue-ai/runtime";
