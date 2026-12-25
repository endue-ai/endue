// Mounts the calendar app on the SDK's test host with a view that records what it was asked to show,
// a fixed clock, and a timer the test fires by hand. The SDK is imported by its workspace path: app
// folders are not workspace packages yet.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type AppMessages, defineUiApp, focusOfBoxes } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import {
  type AppManifest,
  type Item,
  type Permission,
  StubError,
} from "../../../packages/bridge/src/index";
import {
  type CalendarState,
  createCalendar,
  type EditorState,
  type Said,
  type View,
} from "../ui/calendar.js";
import { catalogs } from "./say";

const manifest: AppManifest = JSON.parse(
  readFileSync(join(import.meta.dirname, "../app.json"), "utf8"),
);

type Options = Parameters<typeof createTestHost>[0];
export type Handlers = NonNullable<Options["handlers"]>;
export type Commands = NonNullable<Options["commands"]>;

export interface RecordingView {
  states: CalendarState[];
  editors: Array<EditorState | null>;
  statuses: Said[];
  /** The buttons a status offered (Undo), newest last. */
  acts: Array<{ label: string; run(): void }>;
  focused: number;
  render(state: CalendarState): void;
  editor(state: EditorState | null): void;
  status(said: Said, act?: { label: string; run(): void }): void;
  focus(): void;
  /** Where events lie (ADR 0760): the last state's occurrences in rows 30 high from y 100. */
  where: NonNullable<View["where"]>;
  /** The last state drawn. */
  readonly last: CalendarState;
}

export function recordingView(): RecordingView {
  const view: RecordingView = {
    states: [],
    editors: [],
    statuses: [],
    acts: [],
    focused: 0,
    render: (state) => view.states.push(state),
    editor: (state) => view.editors.push(state),
    status: (text, act) => {
      view.statuses.push(text);
      if (act) view.acts.push(act);
    },
    focus: () => {
      view.focused++;
    },
    where: (kind, ids) => {
      const shown = view.states.at(-1)?.occurrences ?? [];
      const boxes = shown.map((occ, at) =>
        ids.includes(occ.id) ? { x: 60, y: 100 + at * 30, width: 200, height: 30 } : null,
      );
      return focusOfBoxes(boxes, kind, { width: 800, height: 600 });
    },
    get last() {
      const state = view.states.at(-1);
      if (!state) throw new Error("nothing drawn yet");
      return state;
    },
  };
  return view;
}

/** 2026-10-30T09:00:00+09:00, the desk's fixed "today" in the stub fixtures. */
export const NOW = Date.parse("2026-10-30T00:00:00Z");

export interface Mounted {
  host: TestHost;
  view: RecordingView;
  app: ReturnType<typeof createCalendar>;
  /** The app's `ctx.messages`: its words, and the desk's language. */
  messages: AppMessages;
  clock: { now: number };
  /** Fire each timer due at the current clock time. */
  tick(): void;
  params(method: string): unknown[];
  ran(name: string): unknown[];
  settle(): Promise<void>;
}

/** The desk commands the app runs, answered as the desk would. */
const DESK: Commands = {
  "desk.files.changed": () => "reloaded",
  "desk.buffers.update": () => ({}),
};

export async function mount(
  options: {
    handlers?: Handlers;
    commands?: Commands;
    settings?: Record<string, unknown>;
    state?: unknown;
    now?: number;
    view?: Parameters<typeof createCalendar>[1];
    paletteError?: Error;
    /** The desk's language; the calendar then speaks it, where it is not given a locale. */
    language?: "en" | "ko" | "ja" | "zh" | "fr" | "de";
    /** The app's grants, beyond its handlers (data:read for the system calendar's layer). */
    grants?: Permission[];
    /** Items in the stub's index before the app mounts. */
    items?: Item[];
  } = {},
): Promise<Mounted> {
  const settings = options.settings ?? { "endue.calendar.time-zone": "Asia/Seoul" };
  const host = createTestHost({
    appId: "endue.calendar",
    manifestCommands: manifest.contributes?.commands ?? [],
    ...(options.language ? { language: options.language } : {}),
    messages: { folder: "messages", catalogs },
    ...(options.state ? { state: options.state } : {}),
    ...(options.grants ? { grants: options.grants } : {}),
    handlers: {
      "init.get": () => ({ profile: "default", settings }),
      "ui.notify": () => ({ notificationId: "n1" }),
      ...options.handlers,
    },
    commands: { ...DESK, ...options.commands },
  });
  for (const item of options.items ?? []) host.upsert(item);
  const view = recordingView();
  const clock = { now: options.now ?? NOW };
  const pending = new Map<() => void, number>();
  if (options.view) {
    const recording = view.render;
    view.render = (state) => {
      recording(state);
      options.view?.render(state);
    };
    view.status = (text) => {
      view.statuses.push(text);
      options.view?.status(text);
    };
    view.focus = () => {
      view.focused++;
      options.view?.focus();
    };
  }
  let app: ReturnType<typeof createCalendar> | undefined;
  let messages: AppMessages | undefined;
  let ids = 0;
  await defineUiApp(
    {
      mount(ctx) {
        messages = ctx.messages;
        const commands = options.paletteError
          ? {
              ...ctx.commands,
              run: async <T>(name: string, args?: Record<string, unknown>): Promise<T> => {
                if (name === "desk.palette.pick") throw options.paletteError;
                return ctx.commands.run<T>(name, args);
              },
            }
          : ctx.commands;
        app = createCalendar({ ...ctx, commands }, view, {
          now: () => clock.now,
          uid: () => `uid-${++ids}@endue.ai`,
          ...(options.language ? {} : { locale: "en-US" }),
          setTimer: (run, ms) => {
            pending.set(run, clock.now + ms);
            return run;
          },
          clearTimer: (timer) => {
            pending.delete(timer as () => void);
          },
        });
      },
    },
    host.transport,
  );
  const settle = async () => {
    for (let i = 0; i < 6; i++) await host.settle();
  };
  await settle();
  if (!app || !messages) throw new Error("the app did not mount");
  return {
    host,
    view,
    app,
    messages,
    clock,
    tick: () => {
      const due = [...pending].filter(([, at]) => at <= clock.now);
      for (const [run] of due) {
        if (pending.delete(run)) run();
      }
    },
    params: (method) => host.calls.filter((c) => c.method === method).map((c) => c.params),
    ran: (name) => host.ran.filter((r) => r.name === name).map((r) => r.args),
    settle,
  };
}

/** fs.read, fs.write and fs.watch over an in-memory disk; files missing from it are not_found. */
export function disk(files: Record<string, string>): Handlers {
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
  };
}

export const denied = (what: string) =>
  new StubError("permission_denied", `${what} is not granted`);

/** A calendar file's buffer and path, as the desk sends them in every request. */
export const file = (path: string) => ({ buffer: `file:${path}`, path });

export const READ = { permission: "fs:read", paths: ["~/Calendar/**"] } as const;
export const WRITE = { permission: "fs:write", paths: ["~/Calendar/**"] } as const;
