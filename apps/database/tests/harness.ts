// Mounts the Database app on the SDK's test host with a scripted sqlite3 behind `proc.spawn`, a
// scripted PostgreSQL server behind db.* (the test host's StubDatabase, ADR 0281) and a view that
// records what it was asked to show. sqlite3 answers in its real protocol (markers read from the
// arguments, quote mode) and the server as the core's sessions do, so the controller, the engines,
// the runner and the sessions all run as in the desk. The SDK is imported by its workspace path.

import { defineUiApp, untilRead } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import { type AppManifest, StubError } from "../../../packages/bridge/src/index";
import { type ErrorPanel, failureText } from "../../../packages/ui/src/index";
import manifest from "../app.json";
import type { Console } from "../ui/consoles.js";
import { createDatabase, type View } from "../ui/database.js";
import { createDatabaseDrops } from "../ui/dnd.js";
import type { Connection } from "../ui/engines/common.js";
import type { Node } from "../ui/explorer.js";
import type { Feature } from "../ui/feature-host.js";
import type { FormModel, PasswordModel } from "../ui/manage.js";
import { type Script, scriptedDb, scriptedReply } from "./clients";
import { inProcessOutput } from "./output";
import { runsOf } from "./runs-of";

export { type Answer, type Script, scriptedDb, sqliteRun } from "./clients";

type Options = Parameters<typeof createTestHost>[0];
export type Handlers = NonNullable<Options["handlers"]>;
export type Commands = NonNullable<Options["commands"]>;

export interface Spawned {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface FakeClients {
  handlers: Handlers;
  spawned: Spawned[];
  attach(host: TestHost): void;
}

/** sqlite3 and mysql behind proc.spawn; `missing` programs are not found. */
export function fakeClients(script: Script, missing: string[] = []): FakeClients {
  let host: TestHost | undefined;
  let n = 0;
  const spawned: Spawned[] = [];
  const handlers: Handlers = {
    "proc.spawn": (params) => {
      const command = params.command;
      if (missing.includes(command))
        throw new StubError("not_found", `${command}: no such program`);
      const args = params.args ?? [];
      const env = (params.env ?? {}) as Record<string, string>;
      spawned.push({ command, args, env });
      const procId = `p-${++n}`;
      const reply = scriptedReply(command, args, script, env);
      setTimeout(() => {
        for (const stream of ["stdout", "stderr"] as const)
          if (reply[stream])
            host?.emit({
              event: "proc.output",
              data: { procId, stream, data: reply[stream], encoding: "utf8" },
            });
        host?.emit({ event: "proc.exit", data: { procId, code: reply.code } });
      }, 0);
      return { procId, pid: 100 + n };
    },
    "proc.kill": () => ({}),
  };
  return {
    handlers,
    spawned,
    attach: (h) => {
      host = h;
    },
  };
}

export interface RecordingView extends View {
  trees: Node[][];
  consoles: Array<{ model: Console | null; conn: Connection | null }>;
  forms: Array<FormModel | null>;
  passwords: Array<PasswordModel | null>;
  /** What the status line said, a failure by its words. */
  said: string[];
  /** The failures it said, as the panels they are. */
  failures: ErrorPanel[];
  copied: string[];
  inserted: string[];
  previews: string[];
  /** Every model the import wizard was drawn with (null: closed). */
  imports: unknown[];
  /** Every feature dialog shown, and what answers it (undefined: cancelled). */
  dialogs: Array<{ type: string; model: unknown }>;
  answerDialog?: (type: string, model: unknown) => unknown;
  /** The surface's stand-in as the drop target; a spot on it carries what it is in `target`. */
  dropTarget: object;
  landing(element: unknown): unknown;
  targetOf(element: unknown): unknown;
  text: string;
  caret: number;
  selectionEnd: number;
}

export function recordingView(): RecordingView {
  const view: RecordingView = {
    trees: [],
    consoles: [],
    forms: [],
    passwords: [],
    said: [],
    failures: [],
    copied: [],
    inserted: [],
    previews: [],
    imports: [],
    dialogs: [],
    dropTarget: {},
    landing: (element) => element,
    targetOf: (element) => (element as { target?: unknown } | null)?.target,
    text: "",
    caret: 0,
    selectionEnd: -1,
    explorer: (rows) => void view.trees.push(rows),
    console: (model, conn) =>
      void view.consoles.push({
        model: model ? structuredClone({ ...model, execution: null }) : null,
        conn,
      }),
    form: (model) => void view.forms.push(model),
    password: (model) => void view.passwords.push(model),
    say: (said) => {
      if (typeof said === "string") return void view.said.push(said);
      const panel = said as ErrorPanel;
      const parts = [
        panel.text ?? panel.title,
        panel.cause ?? failureText(panel.error),
        panel.also,
      ];
      view.failures.push(panel);
      view.said.push(parts.filter(Boolean).join(" "));
    },
    busy: () => {},
    editor: () => ({
      text: view.text,
      start: view.caret,
      end: view.selectionEnd < 0 ? view.caret : view.selectionEnd,
    }),
    select: () => {},
    replace: (start, end, text) => {
      view.text = view.text.slice(0, start) + text + view.text.slice(end);
    },
    preview: (sql) => void view.previews.push(sql),
    importer: (model) => void view.imports.push(model ? structuredClone(model) : null),
    nodeAt: () => undefined,
    insert: (text) => void view.inserted.push(text),
    copy: async (text) => {
      view.copied.push(text);
      return true;
    },
    focus: () => {},
    selection: () => undefined,
    cell: () => undefined,
    dialog: async (type, model) => {
      view.dialogs.push({ type, model: structuredClone(model) });
      return view.answerDialog?.(type, model);
    },
  };
  return view;
}

export interface Mounted {
  host: TestHost;
  view: RecordingView;
  app: ReturnType<typeof createDatabase>;
  clients: FakeClients;
  store: Record<string, unknown>;
  picks: Array<{ title: string; items: Array<{ id: string; label: string }> }>;
  shown(): Console | null;
  /** The statements each PostgreSQL session ran (db.run), a session a list, in order. */
  sessions(): string[][];
  settle(): Promise<void>;
  /** What `early` was answered. */
  early: unknown;
}

export async function mount(
  options: {
    script?: Script;
    /** The password the scripted PostgreSQL server asks for; without it every sign-in is let in. */
    password?: string;
    missing?: string[];
    commands?: Commands;
    store?: Record<string, unknown>;
    init?: Record<string, unknown>;
    /** Settings the person set, by the app's own key (`confirm`), as settings.get names them. */
    settings?: Record<string, unknown>;
    /** Bridge methods served instead of the scripted clients' (the real processes, for one). */
    handlers?: Handlers;
    grants?: Options["grants"];
    pick?: (args: { title: string; items: Array<{ id: string; label: string }> }) => string;
    /** The features instead of ui/features/index.js's (a fake one, for one). */
    features?: Feature[];
    /** What the app kept with ctx.state, handed back at init as after a restart. */
    state?: unknown;
    /** Answers a feature's dialog (undefined: cancelled). */
    dialog?: (type: string, model: unknown) => unknown;
    /**
     * What the desk asks as soon as the app is there, as when a file or a command opened it. The store
     * then answers a moment later, as the core does.
     */
    early?: (host: TestHost) => Promise<unknown>;
  } = {},
): Promise<Mounted> {
  const clients = fakeClients(options.script ?? (() => ({})), options.missing);
  const store: Record<string, unknown> = { ...options.store };
  const picks: Mounted["picks"] = [];
  let buffers = 0;
  const host = createTestHost({
    appId: "endue.database",
    manifestCommands: (manifest as AppManifest).contributes?.commands,
    db: scriptedDb(options.script ?? (() => ({})), options.password),
    ...(options.grants ? { grants: options.grants } : {}),
    ...(options.settings ? { settings: options.settings } : {}),
    handlers: {
      "store.get": ({ key }) => {
        const read = () => (key in store ? { value: store[key] } : {});
        return options.early
          ? new Promise((answer) => setTimeout(() => answer(read()), 5))
          : read();
      },
      "store.set": ({ key, value }) => {
        store[key] = value;
        return {};
      },
      "init.get": () => ({ profile: "default", settings: options.init ?? {} }),
      ...clients.handlers,
      ...options.handlers,
    },
    ...(options.state === undefined ? {} : { state: options.state }),
    commands: {
      "desk.palette.pick": (args) => {
        const asked = args as { title: string; items: Array<{ id: string; label: string }> };
        picks.push(asked);
        return options.pick ? options.pick(asked) : "";
      },
      "desk.buffers.open": () => `endue.database:${++buffers}`,
      "desk.buffers.update": () => true,
      "desk.buffers.close": () => true,
      ...options.commands,
    },
  });
  clients.attach(host);
  const view = recordingView();
  if (options.dialog) view.answerDialog = options.dialog;
  let app: ReturnType<typeof createDatabase> | undefined;
  let ids = 0;
  await defineUiApp(
    {
      mount(ctx) {
        app = createDatabase(ctx, view, {
          random: () => ((ids++ * 7) % 36) / 36,
          output: inProcessOutput,
          untilRead,
          ...(options.features ? { features: options.features } : {}),
        });
        createDatabaseDrops(ctx, app, view);
      },
    },
    host.transport,
  );
  const asked = options.early?.(host);
  const settle = async () => {
    for (let i = 0; i < 8; i++) {
      await host.settle();
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  };
  await settle();
  if (!app) throw new Error("the app did not mount");
  await app.ready;
  const early = await asked;
  await settle();
  return {
    host,
    view,
    app,
    clients,
    store,
    picks,
    shown: () => view.consoles.at(-1)?.model ?? null,
    sessions: () => sessionsOf(host.calls),
    settle,
    early,
  };
}

/** The SQL of every db.run (and db.script's statements), by session in the order each first ran. */
export function sessionsOf(calls: readonly { method: string; params?: unknown }[]): string[][] {
  const by = new Map<string, string[]>();
  for (const call of runsOf(calls)) {
    if (call.method !== "db.run") continue;
    const { sessionId, sql } = call.params as { sessionId: string; sql: string };
    by.set(sessionId, [...(by.get(sessionId) ?? []), sql]);
  }
  return [...by.values()];
}

/** A saved SQLite connection and a PostgreSQL one, as the store keeps them. */
export const SAVED: Connection[] = [
  {
    id: "c-lite",
    name: "Notes",
    engine: "sqlite",
    host: "",
    port: null,
    database: "",
    user: "",
    ssl: "default",
    sslCa: "",
    file: "~/notes.db",
    tag: "none",
    readOnly: false,
  },
  {
    id: "c-prod",
    name: "Shop",
    engine: "postgresql",
    host: "db.example",
    port: 5432,
    database: "shop",
    user: "app",
    ssl: "require",
    sslCa: "",
    file: "",
    tag: "production",
    readOnly: false,
  },
];
