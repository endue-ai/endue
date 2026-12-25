// Mounts the terminal app on the SDK's test host with a view that records what it was asked to
// do. The SDK is imported by its workspace path, as the other apps' tests do.

import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import { StubError } from "../../../packages/bridge/src/index";
import { wireCommands } from "../ui/commands.js";
import { createDrops } from "../ui/drops.js";
import { createPasteGuard } from "../ui/paste.js";
import { createTerminals } from "../ui/sessions.js";
import type { Platform } from "../ui/shell.js";
import type { Status } from "../ui/types.js";
import { catalogs } from "./say";

type Options = Parameters<typeof createTestHost>[0];
export type Handlers = NonNullable<Options["handlers"]>;
export type Commands = NonNullable<Options["commands"]>;

export interface RecordingView {
  opened: Array<{ id: string; title: string }>;
  writes: Array<{ id: string; data: string | Uint8Array }>;
  lines: Array<{ id: string; text: string }>;
  shown: string[];
  closed: string[];
  cleared: string[];
  titles: Array<{ id: string; title: string }>;
  focused: string[];
  statuses: Status[];
  /** Visual bells, badges (unread notices per tab), exit banners and tab moves. */
  flashes: string[];
  badges: Array<{ id: string; count: number }>;
  ended: Array<{ id: string; text: Status | null }>;
  moved: Array<{ id: string; index: number }>;
  /** Each tab's split layout as the view was given it (#315). */
  layouts: Array<{ tab: string; layout: unknown }>;
  /** What went in through each terminal's paste guard, and the questions it asked. */
  pasted: Array<{ id: string; text: string }>;
  asked: Array<{ id: string; lines: number }>;
  /** Whether the program brackets pastes, and the person's answer to a paste question. */
  bracketed: boolean;
  answer: boolean;
  /** The panes' stand-in as the drop target. */
  dropTarget: object;
  size: { cols: number; rows: number };
  open(id: string, title: string): { cols: number; rows: number };
  write(id: string, data: string | Uint8Array): void;
  line(id: string, text: string): void;
  show(id: string): void;
  close(id: string): void;
  clear(id: string): void;
  retitle(id: string, title: string): void;
  focus(id: string): void;
  status(said: Status): void;
  flash(id: string): void;
  badge(id: string, count: number): void;
  end(id: string, said: Status | null): void;
  /** The question over a pane (notes.js): absent unless a test gives one, as on a view without it. */
  confirmEnd?(id: string, words: () => [string, string, string]): Promise<boolean>;
  move(id: string, index: number): void;
  layout(tab: string, layout: unknown): void;
  pasteGuard(id: string): { paste(text: string): Promise<boolean> };
}

export function recordingView(size = { cols: 80, rows: 24 }): RecordingView {
  const view: RecordingView = {
    opened: [],
    writes: [],
    lines: [],
    shown: [],
    closed: [],
    cleared: [],
    titles: [],
    focused: [],
    statuses: [],
    flashes: [],
    badges: [],
    ended: [],
    moved: [],
    layouts: [],
    pasted: [],
    asked: [],
    bracketed: false,
    answer: true,
    dropTarget: {},
    size,
    open: (id, title) => {
      view.opened.push({ id, title });
      return { ...view.size };
    },
    write: (id, data) => view.writes.push({ id, data }),
    line: (id, text) => view.lines.push({ id, text }),
    show: (id) => view.shown.push(id),
    close: (id) => view.closed.push(id),
    clear: (id) => view.cleared.push(id),
    retitle: (id, title) => view.titles.push({ id, title }),
    focus: (id) => view.focused.push(id),
    status: (said) => view.statuses.push(said),
    flash: (id) => view.flashes.push(id),
    badge: (id, count) => view.badges.push({ id, count }),
    end: (id, text) => view.ended.push({ id, text }),
    move: (id, index) => view.moved.push({ id, index }),
    layout: (tab, layout) => view.layouts.push({ tab, layout }),
    pasteGuard: (id) =>
      createPasteGuard({
        paste: (text) => view.pasted.push({ id, text }),
        ask: async (_text, lines) => {
          view.asked.push({ id, lines });
          return view.answer;
        },
        bracketed: () => view.bracketed,
        warn: () => "auto",
      }),
  };
  return view;
}

export interface Mounted {
  host: TestHost;
  view: RecordingView;
  app: ReturnType<typeof createTerminals>;
  /** The params of every call to one bridge method. */
  params(method: string): unknown[];
  /** The args of every run of one desk command. */
  ran(name: string): unknown[];
  /** How many times the app kept its state with the desk. */
  saves(): number;
  /** Wait until the app is quiet: calls answered, follow-ups answered, the snapshot written. */
  settle(): Promise<void>;
}

/** ui.notify answered as the core would, numbering notifications n1, n2, ... */
export function notifications(): Handlers {
  let n = 0;
  return {
    "ui.notify": () => {
      n += 1;
      return { notificationId: `n${n}` };
    },
  };
}

/** proc.* answered as the core would, numbering processes p1, p2, ... */
export function processes(): Handlers {
  let n = 0;
  return {
    "proc.spawn": () => {
      n += 1;
      return { procId: `p${n}`, pid: 1000 + n };
    },
    "proc.write": () => ({}),
    "proc.resize": () => ({}),
    "proc.kill": () => ({}),
  };
}

/** store.* answered as desk-core's storage would, from `kept` (key -> value); `sets` records writes. */
export function store(kept: Record<string, unknown> = {}) {
  const sets: Array<{ key: string; value: unknown }> = [];
  const handlers: Handlers = {
    "store.get": ({ key }) => (key in kept ? { value: kept[key] } : {}),
    "store.set": ({ key, value }) => {
      sets.push({ key, value });
      kept[key] = value;
      return {};
    },
  };
  return { handlers, sets, kept };
}

/** The desk commands the terminal runs, answered as the desk would. */
export function desk(): Commands {
  let buffers = 0;
  return {
    "desk.buffers.open": () => {
      buffers += 1;
      return `endue.terminal:${buffers}`;
    },
    "desk.buffers.update": () => ({}),
    "desk.buffers.close": () => true,
  };
}

export const denied = (what: string) =>
  new StubError("permission_denied", `${what} is not granted`);
export const missing = (what: string) => new StubError("not_found", `${what}: no such program`);

export async function mount(
  options: {
    handlers?: Handlers;
    commands?: Commands;
    state?: unknown;
    /** Which of the terminal's windows it is (ctx.instance); its first by default. */
    instance?: string;
    platform?: Platform;
    settings?: Record<string, unknown>;
    size?: { cols: number; rows: number };
    /** Whether the person looks at a tab: shown, the page visible and focused. None by default. */
    looking?: (id: string) => boolean;
    /** The clock notices read, in ms. */
    now?: () => number;
    /** When the state is kept (keep.js createPace); both at once by default. */
    snapshotMs?: number;
    restMs?: number;
    /** How long an agent's restart waits for the program to end (ADR 0693). */
    restartMs?: number;
    /** The timer a shell's guessed work is checked on (session-protection.js); the page's by default. */
    later?: (ms: number, run: () => void) => () => void;
    /** The desk's language; English by default. */
    language?: "en" | "ko" | "ja" | "zh" | "fr" | "de";
  } = {},
): Promise<Mounted> {
  const host = createTestHost({
    appId: "endue.terminal",
    ...(options.language ? { language: options.language } : {}),
    messages: { folder: "messages", catalogs },
    state: options.state,
    ...(options.instance ? { instance: options.instance } : {}),
    handlers: {
      ...processes(),
      "init.get": () => ({ profile: "default", settings: options.settings ?? {} }),
      ...options.handlers,
    },
    commands: { ...desk(), ...options.commands },
  });
  const view = recordingView(options.size);
  let app: ReturnType<typeof createTerminals> | undefined;
  let saves = 0;
  await defineUiApp(
    {
      mount(ctx) {
        const set = (value: unknown) => {
          saves += 1;
          ctx.state.set(value);
        };
        const state = { get: ctx.state.get, set } as typeof ctx.state;
        app = createTerminals({ ...ctx, state }, view, {
          platform: options.platform ?? "mac",
          snapshotMs: options.snapshotMs ?? 0,
          restMs: options.restMs ?? 0,
          ...(options.restartMs ? { restartMs: options.restartMs } : {}),
          ...(options.looking ? { looking: options.looking } : {}),
          ...(options.now ? { now: options.now } : {}),
          ...(options.later ? { later: options.later } : {}),
        });
        wireCommands(ctx.commands, app);
        createDrops(ctx.dnd, app, view);
        return app.start();
      },
    },
    host.transport,
  );
  const settle = async () => {
    for (let i = 0; i < 6; i++) await host.settle();
  };
  await settle();
  if (!app) throw new Error("the app did not mount");
  return {
    host,
    view,
    app,
    params: (method) => host.calls.filter((c) => c.method === method).map((c) => c.params),
    ran: (name) => host.ran.filter((r) => r.name === name).map((r) => r.args),
    saves: () => saves,
    settle,
  };
}

export const ENV = { TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "endue" };
export const scope = (command: string) =>
  ({ permission: "proc:spawn", commands: [command], pty: true }) as const;
