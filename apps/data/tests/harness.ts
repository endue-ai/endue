// Mounts the data app on the SDK's test host, with a view that records what it was asked to show
// or, in jsdom, with the real view on the app's own index.html. The SDK is imported by its
// workspace path: app folders are not workspace packages yet.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type AppContext,
  defineUiApp,
  keepFiles,
  readBytes,
} from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import { type Language, StubError } from "../../../packages/bridge/src/index";
import type { Status } from "../../../packages/ui/src/index";
import { createData, type SchemaState, type Shown } from "../ui/data.js";
import type { Where } from "../ui/keep.js";
import type { Said } from "../ui/said.js";
import { statusOf } from "../ui/telling.js";
import { createView } from "../ui/view.js";
import { useMessages } from "../ui/words.js";
import { catalogs, speak } from "./words";

speak();

type Options = Parameters<typeof createTestHost>[0];
export type Handlers = NonNullable<Options["handlers"]>;
export type Commands = NonNullable<Options["commands"]>;

export interface RecordingView {
  shown: Array<Shown | null>;
  schemas: Array<{ buffer: string; state: SchemaState }>;
  masks: boolean[];
  statuses: Status[];
  /** How many times the app moved the keyboard focus to its surface. */
  focused: number;
  /** Where the person is in each file, as the page's view would say it (places.js where). */
  places: Map<string, Where>;
  /** What the app gave back to the view as a file came back from a sleep. */
  restored: Array<[string, Partial<Where>]>;
  show(model: Shown | null): void;
  schema(buffer: string, state: SchemaState): void;
  mask(keys: boolean): void;
  status(what: Said | Error): void;
  focus(): void;
  where(buffer: string): Where | undefined;
  restore(buffer: string, where: Partial<Where>): void;
}

export function recordingView(): RecordingView {
  const view: RecordingView = {
    shown: [],
    schemas: [],
    masks: [],
    statuses: [],
    focused: 0,
    places: new Map(),
    restored: [],
    show: (model) => view.shown.push(model),
    schema: (buffer, state) => view.schemas.push({ buffer, state }),
    mask: (keys) => view.masks.push(keys),
    status: (what) => view.statuses.push(statusOf(what)),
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

type AnyView = Parameters<typeof createData>[1];

export interface Mounted<V> {
  host: TestHost;
  view: V;
  app: ReturnType<typeof createData>;
  /** The params of every call to one bridge method. */
  params(method: string): unknown[];
  /** The args of every run of one desk command. */
  ran(name: string): unknown[];
  /** Wait until the app is quiet: calls answered and follow-up calls answered too. */
  settle(): Promise<void>;
}

/** The desk commands the app runs, answered as the desk would. */
const DESK: Commands = {
  "desk.files.changed": () => "reloaded",
};

interface MountOptions {
  handlers?: Handlers;
  commands?: Commands;
  settings?: Record<string, unknown>;
  /** The desk's language; English without it. */
  language?: Language;
  /** What the last sleep kept (ctx.surface.restored). */
  restored?: unknown;
  /** False: resolve once mounted, without waiting for its calls (a test holds one back). */
  settled?: boolean;
  /** What a file above 1 MiB is read in. */
  startWorker?: () => Worker;
}

async function mountWith<V extends AnyView>(
  viewOf: (ctx: AppContext) => V,
  options: MountOptions,
): Promise<Mounted<V>> {
  const host = createTestHost({
    appId: "endue.data",
    messages: { folder: "messages", catalogs },
    ...(options.language === undefined ? {} : { language: options.language }),
    handlers: options.handlers ?? {},
    commands: { ...DESK, ...options.commands },
    settings: options.settings,
    ...(options.restored === undefined ? {} : { restored: options.restored }),
  });
  let app: ReturnType<typeof createData> | undefined;
  let view: V | undefined;
  await defineUiApp(
    {
      mount(ctx) {
        view = viewOf(ctx);
        app = createData(ctx, view, { readBytes, keepFiles, startWorker: options.startWorker });
      },
    },
    host.transport,
  );
  const settle = async () => {
    for (let i = 0; i < 6; i++) await host.settle();
  };
  if (options.settled !== false) await settle();
  if (!app || !view) throw new Error("the app did not mount");
  return {
    host,
    view,
    app,
    params: (method) => host.calls.filter((c) => c.method === method).map((c) => c.params),
    ran: (name) => host.ran.filter((r) => r.name === name).map((r) => r.args),
    settle,
  };
}

export const mount = (options: MountOptions = {}) => mountWith(recordingView, options);

/** The app's index.html, without its scripts, as the document's body. Needs jsdom. */
export function loadPage(doc: Document = document) {
  const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
  const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "";
  doc.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, "");
  return doc;
}

/** The real view on the app's page, joined to the controller as ui/main.js does. Needs jsdom. */
export async function mountPage(options: MountOptions = {}) {
  loadPage();
  let app: ReturnType<typeof createData> | undefined;
  const mounted = await mountWith((ctx) => {
    useMessages(ctx.messages);
    const view = createView(document, {
      validateWith: () => app?.validateWith(),
      begin: async (path: number[]) => app?.begin(path) ?? "",
      edit: (path: number[], text: string) => app?.edit(path, text),
    });
    ctx.messages.onChange(() => view.relang());
    return view;
  }, options);
  app = mounted.app;
  return mounted;
}

const base64 = (content: string | Uint8Array) => Buffer.from(content).toString("base64");

/**
 * fs.read, fs.list and fs.watch over an in-memory disk (files missing from it are not_found), and
 * store.get and store.set over an in-memory store.
 */
export function disk(
  files: Record<string, string | Uint8Array>,
  store: Record<string, unknown> = {},
): Handlers {
  let watches = 0;
  return {
    "store.get": ({ key }) => (key in store ? { value: store[key] } : {}),
    "store.set": ({ key, value }) => {
      store[key] = value;
      return {};
    },
    "fs.read": ({ path, encoding, offset = 0, length }) => {
      const content = files[path];
      if (content === undefined) throw new StubError("not_found", `no file ${path}`);
      if (encoding === "base64") {
        const bytes = Buffer.from(content);
        return {
          content: base64(
            bytes.subarray(offset, length === undefined ? undefined : offset + length),
          ),
          encoding: "base64",
          size: bytes.length,
        };
      }
      return { content: Buffer.from(content).toString("utf8"), encoding: "utf8" };
    },
    "fs.list": ({ path }) => ({
      entries: Object.keys(files)
        .filter((name) => name.slice(0, name.lastIndexOf("/")) === path)
        .map((name) => ({ name: name.slice(name.lastIndexOf("/") + 1), kind: "file" as const })),
    }),
    "fs.watch": () => ({ watchId: `w${++watches}` }),
  };
}

export const denied = (what: string) =>
  new StubError("permission_denied", `${what} is not granted`);

/** A file's buffer and path, as the desk sends them in every request. */
export const file = (path: string) => ({ buffer: `file:${path}`, path });

/** The exact file scope for a read or watch. */
export const fileRead = (path: string) => ({ permission: "fs:read", paths: [path] }) as const;

/** Where `needle` first starts in `text`, 1-based, as the parsers count lines and columns. */
export function at(text: string, needle: string, from = 0) {
  const offset = text.indexOf(needle, from);
  if (offset < 0) throw new Error(`${needle} is not in the text`);
  const before = text.slice(0, offset);
  const line = before.split("\n").length;
  return { line, col: offset - before.lastIndexOf("\n") };
}

export const bytesOf = (text: string) => new TextEncoder().encode(text);
