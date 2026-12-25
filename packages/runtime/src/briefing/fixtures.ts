/**
 * The desk the briefing's tests run on (ADR 0626): a store with a profile that speaks, the briefing
 * mounted on fake settings, storage and commands, a core answering the calendar, and the attention
 * state, each of which a test can move. Only tests import this.
 */
import type { AttentionState } from "@endue-ai/bridge";
import { vi } from "vitest";
import { Attention } from "../attention/state";
import type { CommandSpec } from "../commands";
import { baseMode } from "../modes/profiles";
import type { ModeEris } from "../modes/types";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { mountBriefing } from "./mount";

export const at = (hour: number, minute = 0, day = 14) =>
  new Date(2026, 11, day, hour, minute).getTime();
const SOURCE = { connector: "desk.calendar", instance: "default" };
const STANDUP = {
  id: "e-1",
  source: SOURCE,
  kind: "event",
  title: "Stand-up",
  updatedAt: new Date(at(0)).toISOString(),
  start: new Date(at(10)).toISOString(),
  end: new Date(at(10, 15)).toISOString(),
};

interface Params {
  query?: { kinds?: string[] };
  permission?: { permission: string; kinds?: string[] };
  reason?: string;
  again?: boolean;
}
const scopeOf = ({ permission }: Params) => permission?.kinds?.[0] ?? permission?.permission ?? "";

/** What else a test takes down at its end. */
export const offs: (() => void)[] = [];

/** Take down every desk a test made: each test file's `afterEach`. */
export function cleared(): void {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
}

export function desk(
  options: {
    now?: number;
    settings?: Record<string, unknown>;
    stored?: Record<string, unknown>;
    locked?: boolean;
    room?: AttentionState;
    /** The person's answers to Eris's questions wait until `answer` is called. */
    unanswered?: boolean;
    /** The end of the desk's start; over already when absent. */
    started?: Promise<void>;
    /** How long the desk must be clear before the first briefing; not at all when absent. */
    settle?: number;
    /** What the person says no to, by permission or kind of item. */
    refuses?: Set<string>;
  } = {},
) {
  const store = new Store(emptyState("en"));
  const eris: ModeEris = {
    scope: { folders: [], calendar: false, mail: false, mic: "off" },
    manner: { interrupt: "attention-only", voice: true, greeting: "Good morning." },
  };
  store.set({ modes: [baseMode({ eris })], modeId: "base" });
  let wall = options.now ?? at(7, 5);
  const values = new Map(Object.entries(options.settings ?? {}));
  const changes = new Set<(keys: string[]) => void>();
  const kept = new Map<string, unknown>(Object.entries(options.stored ?? {}));
  const set = (key: string, value: unknown) => {
    values.set(key, value);
    for (const listener of changes) listener([key]);
  };
  const commands = new Map<string, CommandSpec>();
  const locks = new Set<(locked: boolean) => void>();
  const looks: (() => void)[] = [];
  const said: string[] = [];
  const root = document.createElement("div");
  document.body.append(root);
  const attention = new Attention();
  if (options.room) attention.take(options.room);
  const ctx = {
    attention,
    store,
    ...(options.started ? { started: options.started } : {}),
    wall: () => wall,
    eris: { say: (text: string) => said.push(text), setState: () => {} },
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
      screen: {
        locked: (listener: (locked: boolean) => void) => {
          locks.add(listener);
          listener(options.locked ?? false);
          return () => locks.delete(listener);
        },
      },
    },
    runtime: {
      settings: {
        get: (key: string, fallback?: unknown) => (values.has(key) ? values.get(key) : fallback),
        set: (key: string, value: unknown) => set(key, value),
        onChange: (listener: (keys: string[]) => void) => {
          changes.add(listener);
          return () => changes.delete(listener);
        },
      },
      commands: {
        define: (id: string, spec: CommandSpec) => {
          commands.set(id, spec);
          return () => commands.delete(id);
        },
        has: (id: string) => commands.has(id),
        run: async (id: string, args?: unknown) =>
          commands.get(id)?.run(args ?? {}, undefined as never),
      },
    },
  } as unknown as ShellCtx;
  const answers: (() => void)[] = [];
  const asked = () =>
    new Promise<{ granted: boolean }>((resolve) => answers.push(() => resolve({ granted: true })));
  const core = {
    call: vi.fn(async (method: string, params: Params) => {
      if (method === "perm.request")
        return options.unanswered ? asked() : { granted: !options.refuses?.has(scopeOf(params)) };
      if (method === "data.query")
        return { items: params.query?.kinds?.[0] === "event" ? [STANDUP] : [] };
      if (method === "routines.list") return { routines: [], held: [] };
      if (method === "routines.runs") return { runs: [] };
      throw new Error(`${method} is not here`);
    }),
  };
  const aloud = vi.fn((_text: string, _lang: string) => null);
  const every = (_ms: number, look: () => void) => {
    looks.push(look);
    return () => {};
  };
  const waits = { asked: 30, due: 30 };
  const briefing = mountBriefing(ctx, core as never, {
    root,
    doc: document,
    speak: aloud,
    every,
    settle: options.settle ?? 0,
    ...(options.unanswered ? { waits } : {}),
  });
  offs.push(briefing.dispose);
  const settle = async () => {
    for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return {
    store,
    attention,
    root,
    said,
    aloud,
    kept,
    core,
    commands,
    briefing,
    settle,
    card: () => root.querySelector<HTMLElement>(".eris-briefing"),
    answer: () => {
      for (const answer of answers.splice(0)) answer();
    },
    tick: () => {
      for (const look of looks) look();
    },
    later: (ms: number) => {
      wall += ms;
    },
    set,
    value: (key: string) => values.get(key),
    /** What the person was asked for: an item's kind, or the permission. */
    asked: () =>
      core.call.mock.calls.flatMap(([method, params]) =>
        method === "perm.request" ? [scopeOf(params)] : [],
      ),
    lock: (locked: boolean) => {
      for (const listener of locks) listener(locked);
    },
  };
}
