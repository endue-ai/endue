// Mounts the archives app on the SDK's test host, with a view that records what it was asked to
// show (or the real DOM view, for the view tests). The SDK is imported by its workspace path. The
// host answers fs.url with data: URLs, which hold the whole file, so fs.url is refused unless a
// test asks for it: byteSource then reads by ranged fs.read calls, as it does where the desk gives
// no URL.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byteSource, defineUiApp, keepFiles } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import { type MessageCatalog, StubError } from "../../../packages/bridge/src/index";
import type { Status } from "../../../packages/ui/src/index";
import {
  type ArchiveModel,
  createArchives,
  type PreviewModel,
  type Progress,
  type View,
} from "../ui/archives.js";
import type { StartWorker } from "../ui/library-client.js";
import { bindWords, statusOf } from "../ui/words.js";

/** The app's catalogs, as its manifest's `messages` folder holds them. */
export const LANGUAGES = ["en", "ko", "ja", "zh", "fr", "de"] as const;
export const catalogs = Object.fromEntries(
  LANGUAGES.map((language) => [
    language,
    JSON.parse(readFileSync(join(import.meta.dirname, `../messages/${language}.json`), "utf8")),
  ]),
) as Record<(typeof LANGUAGES)[number], MessageCatalog>;

/** English words as the page says them: `words("say.nothing")`. */
export function words(id: string, params: Record<string, string | number> = {}): string {
  const entry = catalogs.en[id];
  const text =
    typeof entry === "string" ? entry : entry && (params.count === 1 ? entry.one : entry.other);
  if (text === undefined) throw new Error(`no English message ${id}`);
  return text.replace(/\{(\w+)\}/g, (_, name) => String(params[name]));
}

/** What a test that builds a piece of the page binds, as main.js binds ctx.messages. */
export function bindEnglish() {
  bindWords({ t: words, language: () => "en", onChange: () => () => {} });
}
bindEnglish();

type Options = Parameters<typeof createTestHost>[0];
export type Handlers = NonNullable<Options["handlers"]>;
export type Commands = NonNullable<Options["commands"]>;
export type App = ReturnType<typeof createArchives>;

export interface RecordingView extends View {
  archives: Array<ArchiveModel | null>;
  previews: Array<PreviewModel | null>;
  statuses: Status[];
  /** What the progress element was asked to show, null when nothing runs. */
  progresses: Array<Progress | null>;
  /** How many times the app moved the keyboard focus to its tree. */
  focused: number;
  /** The row at the top of the tree, as the page view would answer: a test scrolls it. */
  row: number;
}

export function recordingView(): RecordingView {
  const view: RecordingView = {
    archives: [],
    previews: [],
    statuses: [],
    progresses: [],
    focused: 0,
    row: 0,
    archive: (model) => {
      // The words a model holds are read as the page reads them.
      view.archives.push(
        model && {
          ...model,
          ...(model.note === undefined ? {} : { note: String(model.note) }),
          ...(model.refusal === undefined ? {} : { refusal: String(model.refusal) }),
        },
      );
      if (model?.top !== undefined) view.row = model.top;
    },
    top: () => view.row,
    preview: (model) =>
      view.previews.push(
        model?.kind === "message" ? { ...model, text: String(model.text) } : model,
      ),
    status: (words) => view.statuses.push(statusOf(words)),
    progress: (progress) => view.progresses.push(progress),
    focus: () => {
      view.focused++;
    },
  };
  return view;
}

export interface Mounted<V extends View> {
  host: TestHost;
  view: V;
  app: App;
  params(method: string): unknown[];
  ran(name: string): unknown[];
  settle(): Promise<void>;
}

/** The desk commands the app runs, answered as the desk would. */
const DESK: Commands = {
  "desk.files.changed": () => "reloaded",
};

export interface MountOptions<V extends View> {
  files?: Options["files"];
  grants?: Options["grants"];
  prompt?: Options["prompt"];
  handlers?: Handlers;
  commands?: Commands;
  /** The view to mount with; a recording view by default. */
  view?: (app: () => App | undefined) => V;
  /** Serve fs.url (data: URLs) instead of refusing it. */
  urls?: boolean;
  /** The SDK's startWorker; without it the library's formats open in the frame. */
  startWorker?: StartWorker;
  /** What the last sleep kept (ctx.surface.restored). */
  restored?: unknown;
  /** The desk's language at start; English by default. */
  language?: (typeof LANGUAGES)[number];
  /** False: resolve once mounted, without waiting for its calls (a test races one). */
  settled?: boolean;
}

export async function mount<V extends View = RecordingView>(
  options: MountOptions<V> = {},
): Promise<Mounted<V>> {
  const host = createTestHost({
    appId: "endue.archives",
    language: options.language ?? "en",
    messages: { folder: "messages", catalogs },
    files: options.files,
    grants: options.grants,
    prompt: options.prompt,
    refuse: options.urls ? {} : { "fs.url": "unsupported" },
    handlers: { "fs.watch": () => ({ watchId: "w1" }), ...options.handlers },
    commands: { ...DESK, ...options.commands },
    ...(options.restored === undefined ? {} : { restored: options.restored }),
  });
  let app: App | undefined;
  let view: V | undefined;
  await defineUiApp(
    {
      async mount(ctx) {
        await ctx.messages.ready;
        bindWords(ctx.messages);
        // A page reads its words when it is built, so a view is made once they are bound.
        view = options.view ? options.view(() => app) : (recordingView() as unknown as V);
        app = createArchives(ctx, view, {
          byteSource,
          startWorker: options.startWorker,
          keepFiles,
        });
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

export const denied = (what: string) =>
  new StubError("permission_denied", `${what} is not granted`);

/** A file's buffer and path, as the desk sends them in every request. */
export const file = (path: string) => ({ buffer: `file:${path}`, path });

export const READ = (folder: string) => ({
  permission: "fs:read" as const,
  paths: [`${folder}/**`],
});
export const WRITE = (folder: string) => ({
  permission: "fs:write" as const,
  paths: [`${folder}/**`],
});

/** The names of the rows the view was last asked to show, in order. */
export const rowNames = (view: RecordingView) => view.archives.at(-1)?.rows.map((r) => r.name);
