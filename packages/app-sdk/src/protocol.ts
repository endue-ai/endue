import type { BridgeEvent, BridgeRequest, BridgeResponse, Language } from "@endue-ai/bridge";
import { type CustomState, customApplier, pageOutline } from "./custom";
import {
  DND_HOST_TYPES,
  type DndAppMessage,
  type DndHostMessage,
  type DragKeys,
  type DropAnswer,
  type PointerLike,
} from "./dnd/types";
import { windowDnd } from "./dnd/window";
import { applyFonts, type ThemeFont } from "./theme-fonts";

/** A key press, as the desk's keymap reads it. */
export interface KeyPress {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** How a request the desk sent went: its result, or why it failed. */
export interface CommandOutcome {
  call: number;
  ok: boolean;
  result?: unknown;
  error?: { code: string; message: string };
}

/** Messages an app frame sends to the runtime. */
export type AppMessage =
  | { type: "desk:hello" }
  | { type: "desk:calls"; calls: BridgeRequest[] }
  | { type: "desk:state"; state: unknown }
  | { type: "desk:close" }
  | { type: "desk:visible"; visible: boolean }
  | ({ type: "desk:reply" } & CommandOutcome)
  | { type: "desk:key"; key: KeyPress }
  /** The app mounted: its first ready (ADR 0061). */
  | { type: "desk:ready" }
  /** The app failed to start: mount threw, or the frame did before ready. */
  | { type: "desk:failed"; message: string }
  /** The answer to the desk's ping `n`, which the SDK sends by itself (`ping.ts`, #39). */
  | { type: "desk:pong"; n: number }
  /** Drag and drop between frames (ADR 0119). */
  | DndAppMessage;

/** Messages the runtime sends to an app frame. */
export type HostMessage =
  | {
      type: "desk:init";
      appId: string;
      /**
       * Which of the app's windows this page is (ADR 0212): `<app id>@<n>`, or the app id for
       * its first. Absent from a desk that opens one window per app.
       */
      instance?: string;
      state: unknown;
      /** What the app kept when the desk last unloaded this frame (ui.surface.state, ADR 0070). */
      restored?: unknown;
      /** The desk's language (desk.language, ADR 0250); desk:language follows each change. */
      language?: Language;
      /** The manifest's `messages`: the folder of the app's catalogs, when it ships them. */
      messages?: string;
    }
  | { type: "desk:results"; results: Array<{ id: number; response: BridgeResponse }> }
  | { type: "desk:event"; event: BridgeEvent }
  | { type: "desk:command"; name: string; args?: unknown; call?: number }
  | { type: "desk:theme"; theme: ThemeState }
  /** The person's own style and script for this app's page (desk.customize, ADR 0398). */
  | { type: "desk:custom"; custom: CustomState }
  /** The desk's language, at start and on each change (desk.language, ADR 0250). */
  | { type: "desk:language"; language: Language }
  /** Whether the frame still takes messages: the SDK answers it by itself (`ping.ts`), never the app. */
  | { type: "desk:ping"; n: number }
  | DndHostMessage;

/** The theme in force: its tokens as CSS custom properties, its fonts, and what the person asked for. */
export interface ThemeState {
  scheme: "light" | "dark";
  contrast: "normal" | "high";
  reducedMotion: boolean;
  variables: Record<string, string>;
  /** The fonts the active theme brings; the frame loads them as FontFace. */
  fonts?: ThemeFont[];
}

/** How the SDK talks to its host: postMessage in a frame, memory in tests. */
export interface Transport {
  send(message: AppMessage): void;
  listen(handler: (message: HostMessage) => void): () => void;
  /** Report chords pressed where the app runs (a frame), for the desk's keymap. */
  keys?(handler: (key: KeyPress) => void): () => void;
  /** Read a file of the app's own folder as JSON (its catalogs); undefined when there is none. */
  catalog?(appId: string, path: string): Promise<unknown>;
  /** Apply the desk's theme where the app runs (a frame's root element). */
  theme?(theme: ThemeState): void;
  /** Apply the person's changes to the page; the script waits for `mounted` (ADR 0398). */
  custom?(custom: CustomState, mounted: Promise<void>): void;
  /** The page's elements as an outline, for writing the person's style (ADR 0398). */
  outline?(): string;
  /** Follow the pointer and the keys while a drag from here lasts; returns the function that stops. */
  follow?(from: PointerLike | undefined, handlers: FollowHandlers): () => void;
  /** The element at a point where the app runs (`document.elementFromPoint`). */
  elementAt?(x: number, y: number): unknown;
  /** Show the effect a drag from here would have (undefined: the drag is over). */
  cursor?(effect: DropAnswer | undefined): void;
  /** Where the pointer was last seen. */
  pointer?(): { x: number; y: number } | undefined;
}

/** What a drag from the frame hears from the pointer: moves, the release, or Escape. */
export interface FollowHandlers {
  move(x: number, y: number, keys: DragKeys): void;
  end(x: number, y: number, keys: DragKeys): void;
  cancel(): void;
}

/** Whether a key press is for the desk: a chord with Meta, Control or Alt, or Escape. */
export function isDeskKey(key: KeyPress): boolean {
  return key.metaKey || key.ctrlKey || key.altKey || key.key === "Escape";
}

const HOST_TYPES = new Set([
  "desk:init",
  "desk:results",
  "desk:event",
  "desk:command",
  "desk:theme",
  "desk:custom",
  "desk:language",
  ...DND_HOST_TYPES,
]);

/** The frame transport: messages go to the parent window and only the parent is heard. */
export function windowTransport(win: Window = window): Transport {
  let appliedVariables = new Set<string>();
  let custom: ((state: CustomState) => void) | undefined;
  return {
    ...windowDnd(win),
    send: (message) => win.parent.postMessage(message, "*"),
    listen: (handler) => {
      const onMessage = (event: MessageEvent) => {
        const data = event.data as { type?: unknown } | null;
        if (event.source !== win.parent || typeof data?.type !== "string") return;
        if (HOST_TYPES.has(data.type)) handler(data as HostMessage);
      };
      win.addEventListener("message", onMessage);
      return () => win.removeEventListener("message", onMessage);
    },
    keys: (handler) => {
      const onKey = (event: KeyboardEvent) => {
        const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
        const press = { key, metaKey, ctrlKey, altKey, shiftKey };
        // A key the app handled itself stays with the app.
        if (!event.defaultPrevented && isDeskKey(press)) handler(press);
      };
      win.addEventListener("keydown", onKey);
      return () => win.removeEventListener("keydown", onKey);
    },
    // An app's files are served at /<app id>/<path> on its own origin (app-origins.ts).
    catalog: async (appId, path) => {
      const response = await win.fetch(new URL(`/${appId}/${path}`, win.location.href));
      return response.ok ? response.json() : undefined;
    },
    outline: () => pageOutline(win.document),
    custom: (state, mounted) => {
      custom ??= customApplier(win, mounted);
      custom(state);
    },
    theme: (theme) => {
      const root = win.document.documentElement;
      for (const name of appliedVariables)
        if (!(name in theme.variables)) root.style.removeProperty(name);
      appliedVariables = new Set(
        Object.keys(theme.variables).filter((name) => name.startsWith("--desk-")),
      );
      for (const [name, value] of Object.entries(theme.variables))
        root.style.setProperty(name, value);
      root.dataset.scheme = theme.scheme;
      root.dataset.contrast = theme.contrast;
      root.dataset.motion = theme.reducedMotion ? "reduce" : "full";
      const Face = (win as Window & { FontFace?: typeof FontFace }).FontFace;
      applyFonts(win.document.fonts, Face, theme.fonts ?? []);
    },
  };
}
