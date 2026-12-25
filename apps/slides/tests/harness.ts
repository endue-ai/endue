// Mounts the slides app on the SDK's test host with a view that records what it was asked to show.
// The SDK is imported by its workspace path: app folders are not workspace packages yet.

import {
  defineUiApp,
  keepFiles,
  readBytes,
  type startWorker,
} from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import type { Language } from "../../../packages/bridge/src/index";
import { StubError } from "../../../packages/bridge/src/index";
import type { Status } from "../../../packages/ui/src/index";
import { createSlides, type Progress, type Shown } from "../ui/slides.js";
import { catalogs } from "./words";

type Options = Parameters<typeof createTestHost>[0];
export type Handlers = NonNullable<Options["handlers"]>;
export type Commands = NonNullable<Options["commands"]>;

export interface RecordingView {
  shown: Array<Shown | null>;
  statuses: Status[];
  /** Every progress the app showed, without its Cancel; null when it hid the bar. */
  phases: Array<Omit<Progress, "cancel"> | null>;
  /** The slide each show was asked for (undefined: where the view left it). */
  slides: Array<number | undefined>;
  focused: number;
  /** The slide the view shows of each buffer, as the page view would answer: a test moves it. */
  at: Record<string, number>;
  /** Press the bar's Cancel, as the person would. */
  cancel(): void;
  show(model: Shown | null, slide?: number): void;
  slideOf(buffer: string): number | undefined;
  status(text: string): void;
  focus(): void;
  progress(value: Progress | null): void;
}

export function recordingView(): RecordingView {
  let cancel = () => {};
  const view: RecordingView = {
    shown: [],
    statuses: [],
    phases: [],
    slides: [],
    focused: 0,
    at: {},
    cancel: () => cancel(),
    show: (model, slide) => {
      view.shown.push(model);
      view.slides.push(slide);
      if (model) view.at[model.buffer] = slide ?? view.at[model.buffer] ?? 0;
    },
    slideOf: (buffer) => view.at[buffer],
    status: (text) => view.statuses.push(text),
    focus: () => {
      view.focused++;
    },
    progress: (value) => {
      if (!value) return void view.phases.push(null);
      const { cancel: press, ...rest } = value;
      cancel = press;
      view.phases.push(rest);
    },
  };
  return view;
}

export interface Mounted {
  host: TestHost;
  view: RecordingView;
  app: ReturnType<typeof createSlides>;
  params(method: string): unknown[];
  ran(name: string): unknown[];
  settle(): Promise<void>;
}

const DESK: Commands = { "desk.files.changed": () => "reloaded" };

export async function mount(
  options: {
    handlers?: Handlers;
    commands?: Commands;
    prompt?: Options["prompt"];
    startWorker?: typeof startWorker;
    /** What the last sleep kept (ctx.surface.restored). */
    restored?: unknown;
    /** False: resolve once mounted, without waiting for its calls (a test holds one back). */
    settled?: boolean;
    language?: Language;
  } = {},
): Promise<Mounted> {
  const host = createTestHost({
    appId: "endue.slides",
    handlers: options.handlers ?? {},
    commands: { ...DESK, ...options.commands },
    prompt: options.prompt,
    language: options.language,
    messages: { folder: "messages", catalogs },
    ...(options.restored === undefined ? {} : { restored: options.restored }),
  });
  const view = recordingView();
  let app: ReturnType<typeof createSlides> | undefined;
  await defineUiApp(
    {
      async mount(ctx) {
        await ctx.messages.ready;
        app = createSlides(ctx, view, {
          read: readBytes,
          startWorker: options.startWorker,
          keepFiles,
        });
      },
    },
    host.transport,
  );
  const settle = async () => {
    for (let i = 0; i < 4; i++) await host.settle();
  };
  if (options.settled !== false) await settle();
  if (!app) throw new Error("the app did not mount");
  return {
    host,
    view,
    app,
    params: (method) => host.calls.filter((c) => c.method === method).map((c) => c.params),
    ran: (name) => host.ran.filter((r) => r.name === name).map((r) => r.args),
    settle,
  };
}

/**
 * fs.read (base64, in ranges, with the size) and fs.watch over an in-memory disk; files missing
 * from it are not_found. Without fs.url the SDK's readBytes reads through fs.read.
 */
export function disk(files: Record<string, Uint8Array>): Handlers {
  let watches = 0;
  return {
    "fs.read": ({ path, offset = 0, length }) => {
      const content = files[path];
      if (content === undefined) throw new StubError("not_found", `no file ${path}`);
      const end = length === undefined ? content.length : offset + length;
      const part = Buffer.from(content.subarray(offset, end)).toString("base64");
      return { content: part, encoding: "base64", size: content.length };
    },
    "fs.watch": () => ({ watchId: `w${++watches}` }),
  };
}

export const denied = (what: string) =>
  new StubError("permission_denied", `${what} is not granted`);

/** A file's buffer and path, as the desk sends them in every request. */
export const file = (path: string) => ({ buffer: `file:${path}`, path });

/** The scope slides read a file with: its folder. */
export const readScope = (folder: string) => ({ permission: "fs:read", paths: [`${folder}/**`] });
