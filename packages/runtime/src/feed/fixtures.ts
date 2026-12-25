/**
 * The desk the feed's tests run on (ADR 0625, ADR 0629): a store with a profile that speaks, the
 * feed mounted on fake settings, storage, notices, a core answering calendar and mail, and the
 * attention state, each of which a test can move. Only tests import this.
 */
import type { EventItem, MessageItem } from "@endue-ai/bridge";
import { vi } from "vitest";
import { Attention } from "../attention/state";
import { baseMode } from "../modes/profiles";
import type { ModeEris } from "../modes/types";
import type { Notice } from "../notify";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { FEED_KEY } from "./settings";
import { mountFeed } from "./speak";

export const T0 = Date.parse("2026-12-14T00:50:00Z");
export const ROOM = "https://example.zoom.us/j/42";

export const standup: EventItem = {
  id: "e-1",
  source: { connector: "desk.calendar", instance: "default" },
  kind: "event",
  title: "Standup",
  updatedAt: "2026-12-13T00:00:00Z",
  start: "2026-12-14T01:00:00Z",
  end: "2026-12-14T01:15:00Z",
  location: ROOM,
};

export const notice = (title: string, over: Partial<Notice> = {}): Notice => ({
  id: `n-${title}`,
  caller: "endue.usage",
  title,
  level: "warning",
  at: 0,
  held: false,
  ...over,
});

/** How the desk starts: when its start is over, how long it must be clear, and what the person says. */
export interface DeskStart {
  started?: Promise<void>;
  settle?: number;
  /** The person's answer for each kind, or what the question fails with; a yes when absent. */
  answers?: Partial<Record<string, boolean | Error>>;
}

export function desk(
  settings: Record<string, unknown> = {},
  events: EventItem[] = [],
  stored?: unknown,
  start: DeskStart = {},
) {
  const store = new Store(emptyState("ko"));
  const eris: ModeEris = {
    scope: { folders: [], calendar: false, mail: false, mic: "off" },
    manner: { interrupt: "attention-only", voice: true, greeting: "" },
  };
  store.set({ modes: [baseMode({ eris })], modeId: "base" });
  const values = new Map(Object.entries(settings));
  const changes = new Set<(keys: string[]) => void>();
  const kept = new Map<string, unknown>(stored ? [[FEED_KEY, stored]] : []);
  const pushed = new Set<(n: Notice) => void>();
  const looks: (() => void)[] = [];
  let wall = T0;
  const said: string[] = [];
  const briefed: string[] = [];
  const messages: MessageItem[] = [];
  const attention = new Attention();
  let system: unknown = { volume: 1, muted: false, appearance: "dark", power: { battery: false } };
  const ctx = {
    store,
    wall: () => wall,
    eris: { say: (text: string) => said.push(text), setState: () => {} },
    brief: (line: string) => void briefed.push(line),
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
      perm: { request: vi.fn(async () => true) },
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
        define: vi.fn(() => () => {}),
        has: (id: string) => id === "endue.system.state",
        run: vi.fn(async () => undefined),
      },
      notices: {
        onPushed: (listener: (n: Notice) => void) => {
          pushed.add(listener);
          return () => pushed.delete(listener);
        },
        activate: vi.fn(async () => {}),
      },
    },
    attention,
    ...(start.started ? { started: start.started } : {}),
  } as unknown as ShellCtx;
  const core = {
    call: vi.fn(
      async (
        method: string,
        params: { query?: { kinds?: string[] }; permission?: { kinds?: string[] } },
      ) => {
        if (method === "perm.request") {
          const answer = start.answers?.[params.permission?.kinds?.[0] ?? ""] ?? true;
          if (answer instanceof Error) throw answer;
          return { granted: answer };
        }
        // The computer as the core reads it: the feed never runs the System app's command.
        if (method === "system.state") return system;
        if (method !== "data.query") return {};
        const kind = params.query?.kinds?.[0];
        return { items: kind === "event" ? events : kind === "message" ? messages : [] };
      },
    ),
  };
  const aloud = vi.fn((_text: string, _lang: string) => null);
  const every = (_ms: number, look: () => void) => {
    looks.push(look);
    look();
    return () => {};
  };
  const off = mountFeed(ctx, core as never, { speak: aloud, every, settle: start.settle ?? 0 });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return {
    store,
    ctx,
    attention,
    value: (key: string) => values.get(key),
    /** What the computer tells of itself from now on. */
    system: (state: unknown) => {
      system = state;
    },
    said,
    /** What her HUD showed for a while (`ctx.brief`). */
    briefed,
    aloud,
    core,
    kept,
    messages,
    off,
    settle,
    push: (n: Notice) => {
      for (const listener of pushed) listener(n);
    },
    /** Every source looks again, and what waits is considered. */
    look: async () => {
      for (const look of looks) look();
      await settle();
    },
    set: (key: string, value: unknown) => {
      values.set(key, value);
      for (const listener of changes) listener([key]);
    },
    later: (ms: number) => {
      wall += ms;
    },
  };
}
