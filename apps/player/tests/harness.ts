// Mounts the player on the SDK's test host with a view that records what it was asked to show. The
// SDK is imported by its workspace path: app folders are not workspace packages yet.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineUiApp, keepFiles } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import { type MessageCatalog, StubError } from "../../../packages/bridge/src/index";
import type { Status } from "../../../packages/ui/src/index";
import { createPlayer, type Model, type PlayerOptions, type PlayerView } from "../ui/player.js";
import { bindWords, statusOf } from "../ui/words.js";

/** The app's catalogs, as its manifest's `messages` folder holds them. */
export const LANGUAGES = ["en", "ko", "ja", "zh", "fr", "de"] as const;
export const catalogs = Object.fromEntries(
  LANGUAGES.map((language) => [
    language,
    JSON.parse(readFileSync(join(import.meta.dirname, `../messages/${language}.json`), "utf8")),
  ]),
) as Record<(typeof LANGUAGES)[number], MessageCatalog>;

/** English words as the page says them: `words("resume.at", { time: "1:00" })`. */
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
export type Files = NonNullable<Options["files"]>;

export interface RecordingView {
  models: Array<Model | null>;
  statuses: Status[];
  /** How many times the app moved the keyboard focus to its surface. */
  focused: number;
  /** Every media type the app asked canPlay about. */
  asked: string[];
  /** What canPlay answers: "maybe" for everything unless a test says otherwise. */
  playable: (type: string) => "" | "maybe" | "probably";
  /** What MSE's isTypeSupported answers: nothing by default, as without MSE. */
  remuxable: (type: string) => boolean;
  /** Whether the software decoder runs: not by default. */
  decodes: boolean;
  show(model: Model | null): void;
  status(text: string): void;
  focus(): void;
  canPlay(type: string): "" | "maybe" | "probably";
  canRemux(type: string): boolean;
  readonly software: boolean;
}

export function recordingView(): RecordingView {
  const view: RecordingView = {
    models: [],
    statuses: [],
    focused: 0,
    asked: [],
    playable: () => "maybe",
    remuxable: () => false,
    decodes: false,
    show: (model) => view.models.push(model === null ? null : structuredClone(model)),
    status: (words) => view.statuses.push(statusOf(words)),
    focus: () => {
      view.focused++;
    },
    canPlay: (type) => {
      view.asked.push(type);
      return view.playable(type);
    },
    canRemux: (type) => view.remuxable(type),
    get software() {
      return view.decodes;
    },
  };
  return view;
}

export interface Mounted<V extends PlayerView = RecordingView> {
  host: TestHost;
  view: V;
  app: ReturnType<typeof createPlayer>;
  /** The model on screen. */
  shown(): Model | null;
  params(method: string): unknown[];
  ran(name: string): unknown[];
  /** The values the app stored with store.set, by key. */
  store: Record<string, unknown>;
  settle(): Promise<void>;
}

const DESK: Commands = { "desk.files.changed": () => "reloaded" };

/** fs.list over the test's files: the names directly inside a folder. */
export function listing(files: Files): Handlers["fs.list"] {
  return ({ path }) => {
    const names = Object.keys(files)
      .filter((p) => p.slice(0, p.lastIndexOf("/")) === path)
      .map((p) => p.slice(p.lastIndexOf("/") + 1));
    if (names.length === 0) throw new StubError("not_found", `${path} does not exist`);
    return { entries: names.sort().map((name) => ({ name, kind: "file" as const })) };
  };
}

export interface MountOptions {
  files?: Files;
  /** fs:read paths granted at start; none by default, so the first visit asks. */
  grants?: string[];
  handlers?: Handlers;
  commands?: Commands;
  /** Settings init.get answers with (endue.player.*). */
  init?: Record<string, unknown>;
  store?: Record<string, unknown>;
  prompt?: Options["prompt"];
  options?: Partial<PlayerOptions>;
  /** What the last sleep kept (ctx.surface.restored). */
  restored?: unknown;
  /** False: resolve once mounted, without waiting for its calls (a test holds one back). */
  settled?: boolean;
  /** The desk's language at start; English by default. */
  language?: (typeof LANGUAGES)[number];
}

export async function mount<V extends PlayerView = RecordingView>(
  options: MountOptions & { view?: V | (() => V) } = {},
): Promise<Mounted<V>> {
  const files = options.files ?? {};
  const store: Record<string, unknown> = { ...options.store };
  let watches = 0;
  const host = createTestHost({
    appId: "endue.player",
    language: options.language ?? "en",
    messages: { folder: "messages", catalogs },
    files,
    grants: (options.grants ?? []).map((path) => ({ permission: "fs:read", paths: [path] })),
    prompt: options.prompt,
    handlers: {
      "fs.list": listing(files),
      "fs.watch": () => ({ watchId: `w${++watches}` }),
      "store.get": ({ key }) => (key in store ? { value: store[key] } : {}),
      "store.set": ({ key, value }) => {
        store[key] = value;
        return {};
      },
      "init.get": () => ({ profile: "default", settings: options.init ?? {} }),
      ...options.handlers,
    },
    commands: { ...DESK, ...options.commands },
    ...(options.restored === undefined ? {} : { restored: options.restored }),
  });
  let view: V | undefined;
  let app: ReturnType<typeof createPlayer> | undefined;
  let urls = 0;
  const player: PlayerOptions = {
    objectUrl: () => `blob:endue.player/${++urls}`,
    revokeUrl: () => {},
    keepFiles,
    ...options.options,
  };
  await defineUiApp(
    {
      async mount(ctx) {
        await ctx.messages.ready;
        bindWords(ctx.messages);
        // A page reads its words when it is built, so a view that is made is made once they are bound.
        view = (
          typeof options.view === "function" ? options.view() : (options.view ?? recordingView())
        ) as V;
        app = createPlayer(ctx, view, player);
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
    shown: () => (view as Partial<RecordingView>).models?.at(-1) ?? null,
    params: (method) => host.calls.filter((c) => c.method === method).map((c) => c.params),
    ran: (name) => host.ran.filter((r) => r.name === name).map((r) => r.args),
    store,
    settle,
  };
}

/** A file's buffer and path, as the desk sends them in every request. */
export const file = (path: string) => ({ buffer: `file:${path}`, path });

export const denied = (what: string) =>
  new StubError("permission_denied", `${what} is not granted`);

/** A fixture made by make-fixtures.sh. */
export const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(join(import.meta.dirname, "fixtures", name)));

/** The scope the player asks for and reads under: the file's folder. */
export const folderScope = (folder: string) => ({
  permission: "fs:read" as const,
  paths: [`${folder}/**`],
});
