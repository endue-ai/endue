// A desk for the tests of what Eris asks (ADR 0621): a store with her manner, her captions and
// voice, settings, commands, a clock that only moves when told, a page that can go out of sight,
// a HUD, and a core whose answers the test sets. It is not a test file itself.
import type { BridgeEvent, PermApprovalData, RoutineHeld } from "@endue-ai/bridge";
import { vi } from "vitest";
import { baseMode } from "../modes/profiles";
import type { ModeEris } from "../modes/types";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { type AsksOptions, mountAsks } from "./ask-mount";

type Manner = ModeEris["manner"];

export interface AskDeskOptions {
  manner?: Partial<Manner>;
  settings?: Record<string, unknown>;
  pending?: PermApprovalData[];
  held?: RoutineHeld[];
  titles?: Record<string, string>;
  /** What `random` gives: 0.32 makes a tier 3 number 38. */
  random?: number;
  /** Her spoken lines go on until the test calls `spoken()`, as a voice that takes its time. */
  slowVoice?: boolean;
  /** The routines `routines.list` answers with (ADR 0622). */
  routines?: { id: string; name: string }[];
  /** A shell storage, so the desk counts how Eris does (ADR 0666). */
  storage?: boolean;
  /** The local agents bridge, for the sessions a held desk.agents.work names (ask-work.ts). */
  localAgents?: unknown;
}

export function askDesk(options: AskDeskOptions = {}) {
  const store = new Store(emptyState("en"));
  const eris: ModeEris = {
    scope: { folders: [], calendar: false, mail: false, mic: "off" },
    manner: { interrupt: "attention-only", voice: false, greeting: "", ...options.manner },
  };
  store.set({ modes: [baseMode({ eris })], modeId: "base" });
  const values = new Map(Object.entries(options.settings ?? {}));
  const changes = new Set<(keys: string[]) => void>();
  let now = 1_000_000;
  let timers: { at: number; run: () => void }[] = [];
  const ticker = {
    now: () => now,
    after: (ms: number, run: () => void) => {
      const timer = { at: now + ms, run };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
  };
  const said: string[] = [];
  const shown: string[] = [];
  const defined = new Map<string, { run: (args?: unknown) => unknown }>();
  const ctx = {
    store,
    ticker,
    wall: () => now,
    eris: { say: (text: string) => said.push(text), setState: () => {} },
    bridge: {
      ...(options.storage
        ? { storage: { get: async () => undefined, set: async () => undefined } }
        : {}),
      ...(options.localAgents ? { localAgents: options.localAgents } : {}),
    },
    runtime: {
      settings: {
        get: (key: string, fallback?: unknown) => (values.has(key) ? values.get(key) : fallback),
        set: (key: string, value: unknown) => {
          values.set(key, value);
          for (const listener of changes) listener([key]);
        },
        onChange: (listener: (keys: string[]) => void) => {
          changes.add(listener);
          return () => changes.delete(listener);
        },
      },
      commands: {
        define: (id: string, spec: { run: (args?: unknown) => unknown }) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
        run: async (id: string, args?: unknown) => defined.get(id)?.run(args),
        list: () => Object.entries(options.titles ?? {}).map(([id, title]) => ({ id, title })),
      },
    },
  } as unknown as ShellCtx;
  const listeners = new Set<(event: BridgeEvent) => void>();
  const call = vi.fn(async (method: string, _params?: unknown): Promise<unknown> => {
    if (method === "perm.pending") return { prompts: [], approvals: options.pending ?? [] };
    if (method === "routines.list")
      return {
        routines: (options.routines ?? []).map((routine) => ({ routine })),
        held: options.held ?? [],
      };
    if (method === "studio.chat.send") return { conversationId: "c-9", runId: "run-2" };
    return {};
  });
  const core = {
    onEvent: (listener: (event: BridgeEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    call,
  };
  const pageListeners = new Map<string, Set<() => void>>();
  const page = {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (kind: string, listener: () => void) => {
      const set = pageListeners.get(kind) ?? new Set();
      set.add(listener);
      pageListeners.set(kind, set);
    },
    removeEventListener: (kind: string, listener: () => void) =>
      pageListeners.get(kind)?.delete(listener),
  };
  let ends: (() => void)[] = [];
  const aloud = vi.fn((_text: string, _lang: string) => {
    if (!options.slowVoice) return null;
    const done = new Promise<void>((end) => ends.push(end));
    return { done, waitForEnd: true, stop: () => {} };
  });
  const asksOptions: AsksOptions = {
    doc: page as unknown as Document,
    speak: aloud,
    random: () => options.random ?? 0.32,
    hud: () => ({ shown: (line: string) => void shown.push(line) }),
  };
  const off = mountAsks(ctx, core as never, asksOptions);
  const fire = (kind: string) => {
    for (const listener of pageListeners.get(kind) ?? []) listener();
  };
  return {
    ctx,
    store,
    said,
    shown,
    aloud,
    call,
    core,
    off,
    /** The settings as they stand. */
    setting: (key: string) => values.get(key),
    calls: (method: string) => call.mock.calls.filter(([m]) => m === method).map(([, p]) => p),
    emit: (event: unknown) => {
      for (const listener of listeners) listener(event as BridgeEvent);
    },
    /** Move the clock on and run the timers that come due. */
    advance: (ms: number) => {
      now += ms;
      const due = timers.filter((t) => t.at <= now);
      timers = timers.filter((t) => t.at > now);
      for (const timer of due) timer.run();
    },
    /** The page going out of sight or coming back. */
    sight: (state: DocumentVisibilityState) => {
      page.visibilityState = state;
      fire("visibilitychange");
    },
    input: () => fire("keydown"),
    /** Her voice finishes what it says (`slowVoice`). */
    spoken: async () => {
      for (const end of ends) end();
      ends = [];
      await settle();
    },
    run: (id: string, args?: unknown) => defined.get(id)?.run(args),
  };
}

/** Let promises and the timers due now settle. */
export async function settle(desk?: { advance(ms: number): void }): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    desk?.advance(0);
  }
}
