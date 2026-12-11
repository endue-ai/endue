/**
 * What every policy module gets from the runtime: the hub (commands, settings, policies), the page,
 * the clock, the bridge and the hosts. Each module in this folder applies one desk.* policy.
 */
import type { BridgeClient, Language } from "@endue-ai/bridge";
import type { Clock } from "../clock";
import type { PolicyHub } from "../hub";
import type { ShortcutRouter } from "../input";
import type { SurfaceHost } from "../surfaces";

export interface DeskContext {
  voice?: import("../eris/local-voice").ErisVoiceHost;
  hearing?: import("../eris/hearing-model").ErisHearingHost;
  hub: PolicyHub;
  root: HTMLElement;
  win: Window;
  clock: Clock;
  bridge: BridgeClient;
  shortcuts: ShortcutRouter;
  surfaces: SurfaceHost;
  /**
   * Keep a message for every app: sent now and after each app's init (the theme, say). With
   * `app`, for that app's windows only (ADR 0398); `drop` forgets it once it is sent.
   */
  share(message: { type: string; [field: string]: unknown }, app?: string, drop?: boolean): void;
  /** Ask a running app and wait for its answer; rejects when it is not running. */
  request(app: string, command: string, args?: unknown): Promise<unknown>;
  /** Whether an app's surface is mounted now. */
  mounted(app: string): boolean;
  /** Mount and reveal an installed UI app; its frame may still be connecting. */
  launch(app: string, automatic?: boolean): Promise<void>;
  /** Resolves once a mounted app has connected; rejects if it stops first or none is mounted. */
  whenReady(app: string): Promise<void>;
  /**
   * Take an app's window away for the rest of this session: by its key (ADR 0212), or the
   * app's first by the app id. Its last window takes the app with it.
   */
  unmount(app: string): void;
  /** A mounted app's open windows by key, the first it opened first (ADR 0212). */
  instances?(app: string): string[];
  /** Open another window of a mounted app: its key; its frame may still be connecting. */
  another?(app: string): string;
  /** An app's window in use: the one that last had the focus or called the desk. */
  inUse?(app: string): string | undefined;
  /** Whether an app has a window: one that started asleep has none until its first use. */
  hasWindow?(app: string): boolean;
  /** As `app` next turns on it opens no window: a profile brings it back (ADR 0456). */
  quietly?(app: string): void;
  /** The desk's language in force (desk.language, ADR 0250), once its policy is installed. */
  language?(): Language;
}

/** A policy module, installed once; dispose undoes what it bound. */
export interface Installed {
  dispose(): void;
}

/** Collects the functions that undo what a module bound. */
export function disposer(): { add(off: () => void): void; dispose(): void } {
  const offs: Array<() => void> = [];
  return {
    add: (off) => void offs.push(off),
    dispose: () => {
      for (const off of offs.splice(0).reverse()) off();
    },
  };
}
