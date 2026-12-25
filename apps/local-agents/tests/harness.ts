// Mounts the Local agents app on the SDK's test host with scripted agent programs behind
// `proc.spawn` and a view that records every view model it was asked to draw. The SDK is imported
// by its workspace path: app folders are not workspace packages yet.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CommandFailed, defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import { type Language, StubError } from "../../../packages/bridge/src/index";
import type { Status } from "../../../packages/ui/src/index";
import { startApp } from "../ui/app.js";
import type { ViewModel } from "../ui/model.js";
import { CLAUDE_STREAM, CODEX_STREAM, VERSIONS } from "./fixtures";

type Options = Parameters<typeof createTestHost>[0];

const app = join(import.meta.dirname, "..");
/** The words of the app's catalogs: every language, as its manifest's `messages` folder holds them. */
export const catalogs = Object.fromEntries(
  ["en", "ko", "ja", "zh", "fr", "de"].map((language) => [
    language,
    JSON.parse(readFileSync(join(app, `messages/${language}.json`), "utf8")),
  ]),
) as Record<Language, Record<string, unknown>>;
/** A message in English, with its parameters filled in: what the tests read from the catalog. */
export function say(id: string, params: Record<string, string | number> = {}): string {
  const entry = catalogs.en[id] as string | { one: string; other: string };
  const text =
    typeof entry === "string" ? entry : Number(params.count) === 1 ? entry.one : entry.other;
  return text.replace(/\{(\w+)\}/g, (_, name) => String(params[name]));
}
export type Handlers = NonNullable<Options["handlers"]>;

export interface ProgramCall {
  procId: string;
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string>;
  /** The command invocation the spawn was made for, so the core confines it (ADR 0665). */
  invocationId?: string;
}

export interface Reply {
  stdout?: string;
  stderr?: string;
  code?: number;
  /** Write stdout, then never exit until killed or ended by the test. */
  hang?: boolean;
  /** Read the input to its end first: answer only once the input is closed. */
  readsInput?: boolean;
}

/** What a program answers; "missing" is a program that is not on PATH. */
export type Script = (call: ProgramCall) => Reply | "missing" | undefined;

export interface FakePrograms {
  handlers: Handlers;
  calls: ProgramCall[];
  killed: string[];
  /** The programs whose input was closed, in order. */
  closed: string[];
  /** The calls to one program, without the --version checks. */
  asked(command: string): ProgramCall[];
  write(procId: string, text: string, stream?: "stdout" | "stderr"): void;
  exit(procId: string, code: number): void;
  attach(host: TestHost): void;
}

/** Programs behind proc.spawn: each spawn answers from the script, as output events and an exit. */
export function fakePrograms(script: Script): FakePrograms {
  let host: TestHost | undefined;
  let n = 0;
  const calls: ProgramCall[] = [];
  const hanging = new Set<string>();
  const killed: string[] = [];
  const closed: string[] = [];
  /** The programs that wait for their input to end, with what they answer then. */
  const reading = new Map<string, Reply>();
  const emit = (event: Parameters<TestHost["emit"]>[0]) => host?.emit(event);
  const write: FakePrograms["write"] = (procId, text, stream = "stdout") =>
    emit({ event: "proc.output", data: { procId, stream, data: text, encoding: "utf8" } });
  const answer = (procId: string, r: Reply) =>
    setTimeout(() => {
      if (r.stdout) write(procId, r.stdout);
      if (r.stderr) write(procId, r.stderr, "stderr");
      if (!r.hang) emit({ event: "proc.exit", data: { procId, code: r.code ?? 0 } });
    }, 0);
  const handlers: Handlers = {
    "proc.spawn": (params) => {
      const procId = `p${++n}`;
      const call: ProgramCall = {
        procId,
        command: params.command,
        args: [...(params.args ?? [])],
        ...(params.cwd ? { cwd: params.cwd } : {}),
        ...(params.env ? { env: params.env } : {}),
        ...(params.invocationId ? { invocationId: params.invocationId } : {}),
      };
      const reply = script(call);
      if (reply === "missing")
        throw new StubError("not_found", `${params.command}: no such program`);
      calls.push(call);
      const r = reply ?? {};
      if (r.hang) hanging.add(procId);
      if (r.readsInput) reading.set(procId, r);
      else answer(procId, r);
      return { procId, pid: 1000 + n };
    },
    "proc.write": ({ procId, close }) => {
      if (close) {
        closed.push(procId);
        const r = reading.get(procId);
        reading.delete(procId);
        if (r) answer(procId, r);
      }
      return {};
    },
    "proc.kill": ({ procId }) => {
      killed.push(procId);
      if (hanging.delete(procId))
        setTimeout(() => emit({ event: "proc.exit", data: { procId, signal: "term" } }), 0);
      return {};
    },
  };
  return {
    handlers,
    calls,
    killed,
    closed,
    asked: (command) =>
      calls.filter(
        (c) => c.command === command && !(c.args.length === 1 && c.args[0] === "--version"),
      ),
    write,
    exit: (procId, code) => {
      hanging.delete(procId);
      emit({ event: "proc.exit", data: { procId, code } });
    },
    attach: (h) => {
      host = h;
    },
  };
}

/**
 * A computer with some agent programs installed: `--version` answers from the fixtures, a
 * question from `answers` (by program), every other program is missing.
 */
export function computer(
  answers: Record<string, Reply | ((call: ProgramCall) => Reply | undefined)> = {
    claude: { stdout: CLAUDE_STREAM },
    codex: { stdout: CODEX_STREAM },
  },
): Script {
  return (call) => {
    const answer = answers[call.command];
    if (!answer) return "missing";
    // A function answers what it wants to; what it leaves undefined is answered as usual.
    const own = typeof answer === "function" ? answer(call) : undefined;
    if (own) return own;
    if (call.args.length === 1 && call.args[0] === "--version")
      return { stdout: VERSIONS[call.command] ?? "1.0.0\n" };
    return typeof answer === "function" ? {} : answer;
  };
}

export interface RecordingView {
  models: ViewModel[];
  said: Status[];
  render(model: ViewModel): void;
  say(said: Status): void;
  latest(): ViewModel;
}

export function recordingView(): RecordingView {
  const view: RecordingView = {
    models: [],
    said: [],
    render: (model) => view.models.push(structuredClone(model)),
    say: (said) => view.said.push(said),
    latest: () => {
      const last = view.models.at(-1);
      if (!last) throw new Error("nothing was drawn");
      return last;
    },
  };
  return view;
}

export async function mount(
  options: {
    script?: Script;
    handlers?: Handlers;
    init?: Record<string, unknown>;
    store?: Record<string, unknown>;
    /** What the palette answers each pick with, in order ("" once they run out); a function sees the request. */
    picks?: Array<string | undefined | ((args: unknown) => unknown)>;
    now?: () => number;
    flushMs?: number;
    /** Whether nobody sees the page. */
    hidden?: () => boolean;
    /** What the window's last page left in ctx.state. */
    state?: unknown;
    /** The desk's language; English by default. */
    language?: Language;
    /** Commands the desk provides besides the palette (desk.apps.open, say), answered this way. */
    commands?: Record<string, (args: unknown) => unknown>;
    /** A second view drawn as the recording one is: the page's own, for the wired tests. */
    also?: { render(model: ViewModel): void; say(said: Status): void; words?(): void };
  } = {},
) {
  const programs = fakePrograms(options.script ?? computer());
  const store: Record<string, unknown> = { ...options.store };
  const picked: unknown[] = [];
  const picks = [...(options.picks ?? [])];
  const host = createTestHost({
    appId: "endue.local-agents",
    state: options.state,
    language: options.language ?? "en",
    messages: { folder: "messages", catalogs: catalogs as never },
    handlers: {
      "store.get": ({ key }) => (key in store ? { value: store[key] } : {}),
      "store.set": ({ key, value }) => {
        store[key] = value;
        return {};
      },
      "init.get": () => ({ profile: "default", settings: { ...options.init } }),
      ...programs.handlers,
      ...options.handlers,
    },
    commands: {
      "desk.palette.pick": (args) => {
        picked.push(args);
        const next = picks.shift();
        if (typeof next === "function") return next(args);
        // The test host answers a failure as failed, not cancelled: "" is the person's cancel.
        return next ?? "";
      },
      ...options.commands,
    },
  });
  programs.attach(host);
  const view = recordingView();
  const { also } = options;
  const drawn = also
    ? {
        render: (model: ViewModel) => {
          view.render(model);
          also.render(model);
        },
        say: (said: Status) => {
          view.say(said);
          also.say(said);
        },
        words: () => also.words?.(),
      }
    : view;
  let started: ReturnType<typeof startApp> | undefined;
  let mounted: Promise<void> = Promise.resolve();
  await defineUiApp(
    {
      mount(ctx) {
        const cancelled = (message: string) =>
          new CommandFailed("endue.local-agents.ask", "cancelled", message);
        mounted = ctx.messages.ready.then(() => {
          started = startApp(ctx, drawn, {
            flushMs: options.flushMs ?? 0,
            cancelled,
            plain: new Set(),
            ...(options.now ? { now: options.now } : {}),
            ...(options.hidden ? { hidden: options.hidden } : {}),
          });
        });
      },
    },
    host.transport,
  );
  await mounted;
  const settle = async () => {
    for (let i = 0; i < 8; i++) {
      await host.settle();
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  };
  await settle();
  if (!started) throw new Error("the app did not mount");
  await started.app.ready;
  await settle();
  return { host, view, programs, store, picked, settle, ...started };
}

export type Mounted = Awaited<ReturnType<typeof mount>>;
