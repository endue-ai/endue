/** What the app host (`apps.ts`) is given: where app files load from, and the runtime. */
import type { AppInfo, BridgeClient, Language, MissingApp } from "@endue-ai/bridge";
import type { StartWindows } from "./frames/start-asleep";
import type { KeyLike } from "./input";
import type { SurfaceSpec } from "./surfaces";

export interface AppHostOptions {
  /**
   * The URL of an app file: desk-app-surface:// in the app (`deskAppUrl`), a dev-server path in tests.
   * A mounted app's frame names its `surface`, so it loads on that surface's own host (#36,
   * `surfaceHost`); the files the desk loads itself (a theme's fonts) name none.
   */
  url(id: string, path: string, revision: number, surface?: string): string;
  /**
   * Native apps (kind `native`) mount too: the compositor draws them from processes of their
   * own (#59). A desk without it (the windowed desk, tests) leaves them out.
   */
  native?: boolean;
}

/** What the host needs from the runtime. */
export interface AppHostDeps {
  bridge: BridgeClient;
  win: Window;
  language?(): Language;
  /** Hear each change of the desk's language. */
  onLanguage?(listener: () => void): void;
  /** An open window's title, `was` until the language changed, is now `title`. */
  retitle?(id: string, title: string, was: string): void;
  open(spec: SurfaceSpec): void;
  close(id: string): void;
  reload(id: string, src: string): void;
  frame(id: string): Window | null;
  /** Show or hide an app's surface (a palette shows itself when asked). */
  show?(id: string, visible: boolean): void;
  /** The person's command opens an app's window: put away what covers it. */
  uncover?(): void;
  /** A key pressed inside an app's frame, for the desk's keymap. */
  key?(id: string, key: KeyLike): void;
  /**
   * The installed apps, each time they are listed (at start and after every app.changed), with
   * those app.list answers as missing (ADR 0963); none when only their titles changed.
   */
  listed?(apps: AppInfo[], missing?: readonly MissingApp[]): void;
  /** A frame reported its start: its first ready, or that it failed to start (ADR 0061). */
  outcome?(id: string, ok: boolean): void;
  /** Load a frame the runtime unloaded again (ADR 0070); true when its frame is live after. */
  wake?(id: string): boolean;
  /** False when a role the app provides went to another app (ADR 0104). */
  mayMount?(info: AppInfo): boolean;
  /**
   * The windows the apps listed at start open, and those that start asleep (#590): there with the
   * app's commands but no surface, which opens on first use. Every app's first when not given.
   */
  atStart?(apps: AppInfo[]): Promise<StartWindows>;
}
