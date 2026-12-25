// Mounts the sheets app on the SDK's test host with a view that records what it was asked to show.
// The SDK is imported by its workspace path: app folders are not workspace packages yet.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineUiApp, keepFiles, readBytes } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import {
  type Catalogs,
  LANGUAGES,
  type Language,
  type MessageParams,
  messageText,
  StubError,
} from "../../../packages/bridge/src/index";
import type { Status } from "../../../packages/ui/src/index";
import { openBook } from "../ui/book.js";
import type { Where } from "../ui/keep.js";
import { createSheets, type Open, type Sheets, type Shown } from "../ui/sheets.js";

/** The app's six catalogs, as its manifest's `messages` folder holds them. */
export const catalogs: Catalogs = Object.fromEntries(
  LANGUAGES.map((language) => [
    language,
    JSON.parse(readFileSync(join(import.meta.dirname, `../messages/${language}.json`), "utf8")),
  ]),
);
/** What createTestHost takes to give the app its words. */
export const hostMessages = { folder: "messages", catalogs };

/** `ctx.messages` over the catalogs, in one language: `set` changes it as the desk does. */
export function words(start: Language = "en") {
  let current = start;
  const listeners = new Set<(language: Language) => void>();
  return {
    ready: Promise.resolve(),
    t: (id: string, params?: MessageParams) => messageText(catalogs, current, id, params),
    language: () => current,
    onChange(listener: (language: Language) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(language: Language) {
      current = language;
      for (const listener of [...listeners]) listener(language);
    },
  };
}

/** One English message, as the page says it. */
export const en = (id: string, params?: MessageParams) => messageText(catalogs, "en", id, params);

type Options = Parameters<typeof createTestHost>[0];
export type Handlers = NonNullable<Options["handlers"]>;
export type Commands = NonNullable<Options["commands"]>;

export interface RecordingView {
  shown: Array<Shown | null>;
  statuses: Status[];
  /** How many times the app moved the keyboard focus to its grid. */
  focused: number;
  /** Where the person is in each file, as the page's view would say it (view.js where). */
  places: Map<string, Where>;
  /** What the app gave back to the view as a file came back from a sleep. */
  restored: Array<[string, Partial<Where>]>;
  show(model: Shown | null): void;
  status(said: Status): void;
  focus(): void;
  where(buffer: string): Where | undefined;
  restore(buffer: string, where: Partial<Where>): void;
}

export function recordingView(): RecordingView {
  const view: RecordingView = {
    shown: [],
    statuses: [],
    focused: 0,
    places: new Map(),
    restored: [],
    show: (model) => view.shown.push(model),
    status: (said) => view.statuses.push(said),
    focus: () => {
      view.focused++;
    },
    where: (buffer) => view.places.get(buffer),
    restore: (buffer, where) => {
      view.restored.push([buffer, where]);
    },
  };
  return view;
}

export interface Mounted {
  host: TestHost;
  view: RecordingView;
  /** What the view calls: edits to the file on screen. */
  app: Sheets;
  /** The params of every call to one bridge method. */
  params(method: string): unknown[];
  /** The args of every run of one desk command. */
  ran(name: string): unknown[];
  /** Wait until the app is quiet: calls answered and follow-up calls answered too. */
  settle(): Promise<void>;
}

/** The desk commands sheets runs, answered as the desk would. */
const DESK: Commands = {
  "desk.files.changed": () => "reloaded",
  "desk.buffers.update": () => ({}),
};

export async function mount(
  options: {
    handlers?: Handlers;
    commands?: Commands;
    settings?: Record<string, unknown>;
    open?: Open;
    /** What the last sleep kept (ctx.surface.restored). */
    restored?: unknown;
    /** False: resolve once mounted, without waiting for its calls (a test holds one back). */
    settled?: boolean;
  } = {},
): Promise<Mounted> {
  const host = createTestHost({
    appId: "endue.sheets",
    handlers: { "init.get": () => ({ profile: "default", settings: {} }), ...options.handlers },
    commands: { ...DESK, ...options.commands },
    settings: options.settings,
    messages: hostMessages,
    ...(options.restored === undefined ? {} : { restored: options.restored }),
  });
  const view = recordingView();
  let app: Sheets | undefined;
  let mounted = false;
  await defineUiApp(
    {
      mount(ctx) {
        app = createSheets(ctx, view, {
          read: readBytes,
          open: options.open ?? openBook,
          keepFiles,
        });
        mounted = true;
      },
    },
    host.transport,
  );
  const settle = async () => {
    for (let i = 0; i < 4; i++) await host.settle();
  };
  if (options.settled !== false) await settle();
  if (!mounted) throw new Error("the app did not mount");
  return {
    host,
    view,
    app: app as Sheets,
    params: (method) => host.calls.filter((c) => c.method === method).map((c) => c.params),
    ran: (name) => host.ran.filter((r) => r.name === name).map((r) => r.args),
    settle,
  };
}

/** Base64 of bytes or of UTF-8 text, as fs.read answers with encoding "base64". */
export const base64 = (data: Uint8Array | string) =>
  Buffer.from(typeof data === "string" ? new TextEncoder().encode(data) : data).toString("base64");

/**
 * fs.read, fs.write (base64) and fs.watch over an in-memory disk of bytes; files missing from it are
 * not_found, and a write puts the bytes it was given there.
 */
export function disk(files: Record<string, Uint8Array | string>): Handlers {
  let watches = 0;
  return {
    "fs.read": ({ path, offset = 0, length }) => {
      const content = files[path];
      if (content === undefined) throw new StubError("not_found", `no file ${path}`);
      const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
      return {
        content: base64(bytes.subarray(offset, length === undefined ? undefined : offset + length)),
        encoding: "base64",
        size: bytes.length,
      };
    },
    "fs.write": ({ path, content, encoding }) => {
      if (encoding !== "base64") throw new StubError("invalid_params", "sheets writes base64");
      files[path] = new Uint8Array(Buffer.from(content, "base64"));
      return { bytesWritten: files[path].length };
    },
    "fs.watch": () => ({ watchId: `w${++watches}` }),
  };
}

export const denied = (what: string) =>
  new StubError("permission_denied", `${what} is not granted`);

/** A file's buffer and path, as the desk sends them in every request. */
export const file = (path: string) => ({ buffer: `file:${path}`, path });

/** A fixture from tests/fixtures, as bytes. */
export const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(import.meta.dirname, "fixtures", name)));
