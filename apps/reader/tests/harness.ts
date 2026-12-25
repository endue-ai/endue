// Mounts the reader on the SDK's test host, with a view that records what it was asked to show or
// with the real DOM view (view.test.ts). The SDK is imported by its workspace path: app folders
// are not workspace packages yet. Books open through the reader's own openers; PDFs through the
// vendored pdf.js (tests/pdfjs.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byteSource, defineUiApp, keepFiles, readBytes } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import { type MessageCatalog, StubError } from "../../../packages/bridge/src/index";
import type { Status } from "../../../packages/ui/src/index";
import { createReader, type ShownModel } from "../ui/reader.js";
import { bindWords } from "../ui/words.js";
import { loadPdfjs } from "./pdfjs";

type Options = Parameters<typeof createTestHost>[0];
export type Handlers = NonNullable<Options["handlers"]>;
export type Commands = NonNullable<Options["commands"]>;
export type Reader = ReturnType<typeof createReader>;

/** What the controller asks of a view. */
export interface View {
  show(model: ShownModel | null): void;
  marks(model: ShownModel): void;
  status(text: string | (() => string), act?: { label: string; run(): void }): void;
  focus(): void;
}

/** The app's catalogs, as its manifest's `messages` folder holds them. */
export const LANGUAGES = ["en", "ko", "ja", "zh", "fr", "de"] as const;
export const catalogs = Object.fromEntries(
  LANGUAGES.map((language) => [
    language,
    JSON.parse(readFileSync(join(import.meta.dirname, `../messages/${language}.json`), "utf8")),
  ]),
) as Record<(typeof LANGUAGES)[number], MessageCatalog>;

/** English words as the page says them: `words("zoom.label", { percent: "100%" })`. */
export function words(id: string, params: Record<string, string | number> = {}): string {
  const entry = catalogs.en[id];
  const text =
    typeof entry === "string" ? entry : entry && (params.count === 1 ? entry.one : entry.other);
  if (text === undefined) throw new Error(`no English message ${id}`);
  return text.replace(/\{(\w+)\}/g, (_, name) => String(params[name]));
}

/** What the real-DOM tests bind, as main.js binds ctx.messages: the English catalog. */
export function bindEnglish() {
  bindWords({ t: words, language: () => "en", onChange: () => () => {} });
}
// A test that builds a piece of the page without mounting the app reads English too.
bindEnglish();

export interface RecordingView extends View {
  shown: Array<ShownModel | null>;
  statuses: Status[];
  focused: number;
}

export function recordingView(): RecordingView {
  const view: RecordingView = {
    shown: [],
    statuses: [],
    focused: 0,
    show: (model) => view.shown.push(model),
    marks: () => {},
    status: (text) => view.statuses.push(typeof text === "function" ? text() : text),
    focus: () => {
      view.focused++;
    },
  };
  return view;
}

export interface Mounted<V extends View> {
  host: TestHost;
  view: V;
  app: Reader;
  params(method: string): unknown[];
  ran(name: string): unknown[];
  settle(): Promise<void>;
}

const DESK: Commands = { "desk.files.changed": () => "reloaded" };

export async function mount<V extends View = RecordingView>(
  options: {
    handlers?: Handlers;
    commands?: Commands;
    pdfjs?: () => Promise<object>;
    view?: (app: () => Reader | undefined) => V;
    /** What the last sleep kept (ctx.surface.restored). */
    restored?: unknown;
    /** The desk's language at start; English by default. */
    language?: (typeof LANGUAGES)[number];
    /** False: resolve once mounted, without waiting for its calls (a test holds one back). */
    settled?: boolean;
  } = {},
): Promise<Mounted<V>> {
  const host = createTestHost({
    appId: "endue.reader",
    handlers: options.handlers ?? {},
    language: options.language ?? "en",
    messages: { folder: "messages", catalogs },
    commands: { ...DESK, ...options.commands },
    ...(options.restored === undefined ? {} : { restored: options.restored }),
  });
  let app: Reader | undefined;
  let view: V | undefined;
  await defineUiApp(
    {
      async mount(ctx) {
        await ctx.messages.ready;
        bindWords(ctx.messages);
        // The page reads its words when it is built, so it is built once they are bound.
        view = (options.view?.(() => app) ?? recordingView()) as V;
        app = createReader(ctx, view, {
          pdfjs: options.pdfjs ?? loadPdfjs,
          byteSource,
          readBytes,
          keepFiles,
        });
      },
    },
    host.transport,
  );
  const settle = async () => {
    for (let i = 0; i < 8; i++) await host.settle();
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

/** fs.read (base64) and fs.watch over an in-memory disk; store.get and store.set over `store`. */
export function disk(
  files: Record<string, Uint8Array>,
  store: Record<string, unknown> = {},
): Handlers {
  let watches = 0;
  return {
    "fs.read": ({ path, encoding, offset = 0, length }) => {
      const bytes = files[path];
      if (bytes === undefined) throw new StubError("not_found", `no file ${path}`);
      if (encoding !== "base64") throw new StubError("invalid_params", "the reader reads base64");
      return {
        content: Buffer.from(
          bytes.slice(offset, length === undefined ? undefined : offset + length),
        ).toString("base64"),
        encoding: "base64",
        size: bytes.length,
      };
    },
    "fs.watch": () => ({ watchId: `w${++watches}` }),
    "store.get": ({ key }) => (key in store ? { value: store[key] } : {}),
    "store.set": ({ key, value }) => {
      store[key] = value;
      return {};
    },
  };
}

export const denied = (what: string) =>
  new StubError("permission_denied", `${what} is not granted`);

/** A file's buffer and path, as the desk sends them in every request. */
export const file = (path: string) => ({ buffer: `file:${path}`, path });

/** The read scope the reader asks with: the file's folder. */
export const folderScope = (path: string) =>
  ({ permission: "fs:read", paths: [`${path.slice(0, path.lastIndexOf("/"))}/**`] }) as const;

/** The app's page, for the DOM view: ui/index.html's body. */
export function loadPage(doc: Document) {
  const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
  const body = html.slice(html.indexOf("<body>") + 6, html.indexOf("</body>"));
  doc.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, "");
}
