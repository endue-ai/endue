// Mounts the web app on the SDK's test host, with a view that records what it was asked to show,
// or with the real view on the test's document. The SDK is imported by its workspace path: app
// folders are not workspace packages yet.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineUiApp, keepFiles, readBytes } from "../../../packages/app-sdk/src/index";
import { type AppMessages, messagesFor } from "../../../packages/app-sdk/src/messages";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import {
  LANGUAGES,
  type Language,
  type MessageCatalog,
  type MessageParams,
  messageText,
  StubError,
} from "../../../packages/bridge/src/index";
import type { Status } from "../../../packages/ui/src/index";
import type { Where } from "../ui/keep.js";
import type { Shown } from "../ui/web.js";
import { createWeb } from "../ui/web.js";

export const app = join(import.meta.dirname, "..");
export const json = (path: string) => JSON.parse(readFileSync(join(app, path), "utf8"));

/** The app's catalogs, by language. */
export const catalogs = Object.fromEntries(
  LANGUAGES.map((language) => [language, json(`messages/${language}.json`)]),
) as Record<Language, MessageCatalog>;

/** What the app's messages say in one language. */
export const inLanguage =
  (language: Language) =>
  (id: string, params: MessageParams = {}) =>
    messageText(catalogs, language, id, params);
export const english = inLanguage("en");

/** The app's words in English, for a view without an app. */
export async function words(): Promise<AppMessages> {
  const messages = messagesFor({ folder: "messages", load: async (path) => json(path) });
  await messages.ready;
  return messages;
}

type Options = Parameters<typeof createTestHost>[0];
export type Handlers = NonNullable<Options["handlers"]>;
export type Commands = NonNullable<Options["commands"]>;

/** What the app shows on the progress bar, or null when it hides it. */
export type Progress = {
  label: string;
  value: number | null;
  max: number;
  detail: string;
  cancel(): void;
} | null;

export interface RecordingView {
  shown: Array<Shown | null>;
  statuses: Status[];
  progresses: Progress[];
  /** Where each show was asked to put the view (undefined: where it was). */
  wheres: Array<Where | undefined>;
  /** How many times the app moved the keyboard focus to its surface. */
  focused: number;
  /** Where the person is in the file shown, as the real view would answer: a test moves it. */
  here: Where | null;
  show(file: Shown | null, job?: unknown, where?: Where): void;
  where(): Where | null;
  status(said: Status): void;
  progress(value: Progress): void;
  focus(): void;
}

export function recordingView(): RecordingView {
  const view: RecordingView = {
    shown: [],
    statuses: [],
    progresses: [],
    wheres: [],
    focused: 0,
    here: null,
    show: (file, _job, where) => {
      view.shown.push(file);
      view.wheres.push(where);
    },
    where: () => view.here,
    status: (said) => view.statuses.push(said),
    progress: (value) => view.progresses.push(value),
    focus: () => {
      view.focused++;
    },
  };
  return view;
}

type View = Parameters<typeof createWeb>[1];

/** What the view asks of the app: open a local file or a link, or say something. */
export interface Actions {
  open(path: string): unknown;
  external(url: string): unknown;
  say(id: string): void;
}

export interface Mounted<V> {
  host: TestHost;
  view: V;
  /** The params of every call to one bridge method. */
  params(method: string): unknown[];
  /** The args of every run of one desk command. */
  ran(name: string): unknown[];
  /** Wait until the app is quiet: calls answered and follow-up calls answered too. */
  settle(): Promise<void>;
}

/** The desk commands web runs, answered as the desk would. */
const DESK: Commands = {
  "desk.files.changed": () => "reloaded",
  "desk.files.open": (args) => `file:${(args as { path: string }).path}`,
};

export async function mount<V extends View = RecordingView>(
  options: {
    handlers?: Handlers;
    commands?: Commands;
    /** Make the view from the app's actions and words; a recording view by default. */
    view?: (actions: Actions, messages: AppMessages) => V;
    /** The desk's language; English by default. */
    language?: Language;
    /** The rest of createWeb's options: startWorker, the worker threshold. */
    options?: Partial<Parameters<typeof createWeb>[2]>;
    /** What the last sleep kept (ctx.surface.restored). */
    restored?: unknown;
    /** False: resolve once mounted, without waiting for its calls (a test holds one back). */
    settled?: boolean;
  } = {},
): Promise<Mounted<V>> {
  const host = createTestHost({
    appId: "endue.web",
    handlers: options.handlers ?? {},
    commands: { ...DESK, ...options.commands },
    messages: { folder: "messages", catalogs },
    ...(options.language === undefined ? {} : { language: options.language }),
    ...(options.restored === undefined ? {} : { restored: options.restored }),
  });
  let web: ReturnType<typeof createWeb> | undefined;
  const actions: Actions = {
    open: (path: string) => web?.open(path),
    external: (url: string) => web?.external(url),
    say: (id: string) => web?.say(id),
  };
  let view: V | undefined;
  await defineUiApp(
    {
      mount(ctx) {
        view = (options.view ? options.view(actions, ctx.messages) : recordingView()) as V;
        web = createWeb(ctx, view, { read: readBytes, keepFiles, ...options.options });
      },
    },
    host.transport,
  );
  const settle = async () => {
    for (let i = 0; i < 4; i++) await host.settle();
  };
  if (options.settled !== false) await settle();
  if (!web || !view) throw new Error("the app did not mount");
  return {
    host,
    view,
    params: (method) => host.calls.filter((c) => c.method === method).map((c) => c.params),
    ran: (name) => host.ran.filter((r) => r.name === name).map((r) => r.args),
    settle,
  };
}

const base64 = (bytes: Uint8Array | string) =>
  Buffer.from(typeof bytes === "string" ? Buffer.from(bytes, "utf8") : bytes).toString("base64");

/** The bytes of a file on the in-memory disk. */
const bytesOf = (content: Uint8Array | string) =>
  typeof content === "string" ? new Uint8Array(Buffer.from(content, "utf8")) : content;

/**
 * fs.read (base64, in ranges with the file's size, as readBytes asks when the desk gives no URL)
 * and fs.watch over an in-memory disk; files missing from it are not_found.
 */
export function disk(files: Record<string, Uint8Array | string>): Handlers {
  let watches = 0;
  return {
    "fs.read": ({ path, offset = 0, length }) => {
      const content = files[path];
      if (content === undefined) throw new StubError("not_found", `no file ${path}`);
      const bytes = bytesOf(content);
      const end = length === undefined ? bytes.length : offset + length;
      return {
        content: base64(bytes.subarray(offset, end)),
        encoding: "base64",
        size: bytes.length,
      };
    },
    "fs.watch": () => ({ watchId: `w${++watches}` }),
  };
}

export const denied = (what: string) =>
  new StubError("permission_denied", `${what} is not granted`);

/** The fs.read calls readBytes makes for a whole file of `size` bytes without a URL. */
export const ranged = (path: string, scope: unknown, size: number) => [
  { path, encoding: "base64", offset: 0, length: 0, scope },
  ...(size ? [{ path, encoding: "base64", offset: 0, length: size, scope }] : []),
];

/** A file's buffer and path, as the desk sends them in every request. */
export const file = (path: string) => ({ buffer: `file:${path}`, path });

/** The read grant for one folder, as the app asks for it and passes it. */
export const folder = (path: string) => ({ permission: "fs:read", paths: [`${path}/**`] }) as const;

/** The app's own page, ui/index.html, put into the test's document. */
export function loadPage(doc: Document) {
  const html = readFileSync(join(app, "ui/index.html"), "utf8");
  const page = new DOMParser().parseFromString(html, "text/html");
  for (const script of page.querySelectorAll("script")) script.remove();
  doc.body.replaceChildren(...[...page.body.children].map((node) => doc.importNode(node, true)));
}

/** A fixture made by tests/fixtures/make.sh. */
export const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(import.meta.dirname, "fixtures", name)));
