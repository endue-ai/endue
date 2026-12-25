// Mounts the notes app on the SDK's test host with a view that records what it was asked to show.
// The SDK is imported by its workspace path: app folders are not workspace packages yet.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type AppContext,
  applyTextChange,
  defineUiApp,
  focusOfBoxes,
  isTextChange,
  keepFiles,
  textChange,
} from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import {
  type AppManifest,
  type Catalogs,
  type CmdFocus,
  type DirEntry,
  LANGUAGES,
  type Language,
  type MessageParams,
  messageText,
  StubError,
} from "../../../packages/bridge/src/index";
import type { Status } from "../../../packages/ui/src/index";
import { createNotes, type NoteModel } from "../ui/notes.js";

const manifest: AppManifest = JSON.parse(
  readFileSync(join(import.meta.dirname, "../app.json"), "utf8"),
);

/** The app's six catalogs, as its manifest's `messages` folder holds them. */
export const catalogs: Catalogs = Object.fromEntries(
  LANGUAGES.map((language) => [
    language,
    JSON.parse(readFileSync(join(import.meta.dirname, `../messages/${language}.json`), "utf8")),
  ]),
);
/** What createTestHost takes to give the app its words. */
export const hostMessages = { folder: "messages", catalogs };

/** `ctx.messages` over the catalogs, in one language, for what is built without a host. */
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

type Options = Parameters<typeof createTestHost>[0];
export type Handlers = NonNullable<Options["handlers"]>;
export type Commands = NonNullable<Options["commands"]>;

/** Where the note's caret and scroll are, and the text at the top of the page. */
export interface Place {
  start: number;
  end: number;
  scroll: number;
  top?: [number, number];
}

export interface RecordingView {
  notes: Array<NoteModel | null>;
  statuses: Status[];
  /** The buttons the status line offered (Undo), newest last. */
  acts: Array<{ label: string; run(): void }>;
  /** How many times the app moved the keyboard focus to its text area. */
  focused: number;
  /** The caret and scroll `where()` reports, as a person left them. */
  at: Place;
  /** Every caret and scroll the app put back. */
  places: Place[];
  /** Every text a drop put in at the caret. */
  inserted: string[];
  /** The page's stand-in as a drop target, and a spot on it for `host.dnd.drop({ over })`. */
  dropTarget: object;
  spot: { parentNode: object };
  landing(element: unknown): unknown;
  insert(text: string): void;
  note(model: NoteModel | null): void;
  status(said: Status, act?: { label: string; run(): void }): void;
  focus(): void;
  where(): Place;
  place(at: Place): void;
  /** Every place an answer asked for (ADR 0760): a row 48 high per note, from y 40. */
  marked: Array<{ kind: "read" | "write"; paths: string[] }>;
  marks(kind: "read" | "write", paths: string[]): CmdFocus | undefined;
}

export function recordingView(): RecordingView {
  const view: RecordingView = {
    notes: [],
    statuses: [],
    acts: [],
    focused: 0,
    at: { start: 0, end: 0, scroll: 0 },
    places: [],
    inserted: [],
    dropTarget: {},
    spot: { parentNode: {} },
    landing: (element) => element,
    insert: (text) => view.inserted.push(text),
    note: (model) => view.notes.push(model),
    status: (said, act) => {
      view.statuses.push(said);
      if (act) view.acts.push(act);
    },
    focus: () => {
      view.focused++;
    },
    where: () => ({ ...view.at }),
    place: (at) => view.places.push(at),
    marked: [],
    marks: (kind, paths) => {
      view.marked.push({ kind, paths });
      const rows = paths.map((_, at) => ({ x: 0, y: 40 + at * 48, width: 240, height: 48 }));
      return focusOfBoxes(rows, kind);
    },
  };
  view.spot = { parentNode: view.dropTarget };
  return view;
}

export interface Mounted {
  host: TestHost;
  view: RecordingView;
  app: ReturnType<typeof createNotes>;
  /** The app context the SDK handed the app, for modules mounted beside it. */
  ctx: AppContext;
  /** The params of every call to one bridge method. */
  params(method: string): unknown[];
  /** The args of every run of one desk command. */
  ran(name: string): unknown[];
  /** Wait until the app is quiet: calls answered and follow-up calls answered too. */
  settle(): Promise<void>;
}

/** The desk commands notes runs, answered as the desk would. */
const DESK: Commands = {
  "desk.files.changed": () => "reloaded",
  "desk.buffers.update": () => ({}),
};

export async function mount(
  options: { handlers?: Handlers; commands?: Commands; restored?: unknown } = {},
): Promise<Mounted> {
  const host = createTestHost({
    appId: "endue.notes",
    manifestCommands: manifest.contributes?.commands ?? [],
    handlers: options.handlers ?? {},
    commands: { ...DESK, ...options.commands },
    messages: hostMessages,
    ...(options.restored === undefined ? {} : { restored: options.restored }),
  });
  const view = recordingView();
  let app: ReturnType<typeof createNotes> | undefined;
  let context: AppContext | undefined;
  await defineUiApp(
    {
      async mount(ctx) {
        context = ctx;
        app = createNotes(ctx, view, { keepFiles, textChange, applyTextChange, isTextChange });
        await app.ready;
      },
    },
    host.transport,
  );
  const settle = async () => {
    for (let i = 0; i < 4; i++) await host.settle();
  };
  await settle();
  if (!app || !context) throw new Error("the app did not mount");
  return {
    host,
    view,
    app,
    ctx: context,
    params: (method) => host.calls.filter((c) => c.method === method).map((c) => c.params),
    ran: (name) => host.ran.filter((r) => r.name === name).map((r) => r.args),
    settle,
  };
}

/** What `fs.list` says of the in-memory disk besides names: modification times and symlinks. */
export interface DiskMeta {
  /** modifiedAt by file path; a file without one is listed without it. */
  times?: Record<string, string>;
  /** Paths listed as symlinks, whatever they point at. */
  links?: string[];
}

/**
 * fs.read, fs.write, fs.watch and fs.list over an in-memory disk; files missing from it are
 * not_found. Folders are the paths the files are under.
 */
export function disk(files: Record<string, string>, meta: DiskMeta = {}): Handlers {
  let watches = 0;
  return {
    "fs.read": ({ path }) => {
      const content = files[path];
      if (content === undefined) throw new StubError("not_found", `no file ${path}`);
      return { content, encoding: "utf8" };
    },
    "fs.write": ({ path, content }) => {
      files[path] = content;
      return { bytesWritten: content.length };
    },
    "fs.watch": () => ({ watchId: `w${++watches}` }),
    "fs.list": ({ path }) => {
      const prefix = `${path}/`;
      const entries = new Map<string, DirEntry>();
      for (const [file, content] of Object.entries(files)) {
        if (!file.startsWith(prefix)) continue;
        const [name = "", ...rest] = file.slice(prefix.length).split("/");
        const at = meta.times?.[file];
        if (meta.links?.includes(`${prefix}${name}`)) entries.set(name, { name, kind: "symlink" });
        else if (rest.length > 0) entries.set(name, { name, kind: "dir" });
        else
          entries.set(name, {
            name,
            kind: "file",
            size: new TextEncoder().encode(content).length,
            ...(at ? { modifiedAt: at } : {}),
          });
      }
      if (entries.size === 0) throw new StubError("not_found", `no folder ${path}`);
      return { entries: [...entries.values()] };
    },
  };
}

export const denied = (what: string) =>
  new StubError("permission_denied", `${what} is not granted`);

/** A note's buffer and path, as the desk sends them in every request. */
export const note = (path: string) => ({ buffer: `file:${path}`, path });

export const NOTES_READ = { permission: "fs:read", paths: ["~/Notes/**"] } as const;
export const NOTES_WRITE = { permission: "fs:write", paths: ["~/Notes/**"] } as const;
