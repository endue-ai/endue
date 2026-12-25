// The rail on a test desk (Rail.test.ts, Rail.arrange.test.ts): a runtime with the commands a test
// names, the system's state, a notification centre and a core, on a wall clock that stands still.
import type { SystemState } from "@endue-ai/bridge";
import { vi } from "vitest";
import type { ShellCtx } from "./context";
import { EDGES } from "./edges";
import { mountRail } from "./Rail";
import { type DeskState, emptyState, Store } from "./state";

export const MINUTE = 60_000;
/** 12 December 2026, 16:40 in the zone the tests run in. */
export const NOW = new Date(2026, 11, 12, 16, 40).getTime();
export const SYSTEM: SystemState = {
  volume: 60,
  muted: false,
  appearance: "dark",
  power: { battery: true, charge: 82, charging: false, minutesLeft: 250 },
  wifi: { on: true, network: "Home" },
  bluetooth: { on: true, devices: [{ name: "Buds", connected: true }] },
};
const keyOf = (command: string) => (command === "desk.windows.tile" ? "⌥⌘G" : "");
export const tr = (key: string, vars?: Record<string, unknown>) =>
  vars ? `${key} ${JSON.stringify(vars)}` : key;
export const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

export interface Rig {
  root: HTMLDivElement;
  store: Store;
  run: ReturnType<typeof vi.fn>;
  call: ReturnType<typeof vi.fn>;
  told: () => void;
  dispose: () => void;
}

/**
 * A rail on a desk whose runtime has the commands named in `has` (the system's when `system` is
 * given), a notification centre when `unread` is given, and a core answering `call`.
 */
export function mount(
  options: {
    state?: DeskState;
    system?: SystemState;
    unread?: () => number;
    has?: string[];
    call?: (method: string, params: unknown) => unknown;
    /** The desk's start, when a test holds it (`ShellCtx.started`). */
    started?: Promise<void>;
    /** How the edges show what they hold (ADR 0816): every way there unless a test says. */
    edges?: "one" | "all";
  } = {},
): Rig {
  const store = new Store(options.state ?? emptyState("en"));
  let system = options.system;
  const run = vi.fn(async (id: string, args?: { change?: number; muted?: boolean }) => {
    if (id === "endue.system.volume" && system)
      system = { ...system, volume: system.volume + (args?.change ?? 0) };
    return undefined;
  });
  const commands = new Set([
    ...(options.system
      ? [
          "endue.system.state",
          "endue.system.radios",
          "endue.system.volume",
          "endue.system.mute",
          "endue.system.wifi",
          "endue.system.bluetooth",
          "endue.system.appearance",
          "endue.system.open",
          "endue.system.play-pause",
        ]
      : []),
    ...(options.has ?? []),
  ]);
  let listener: (() => void) | undefined;
  // The computer as the core reads it (system.state): the rail looks there, not at the System
  // app's commands, which would wake the app (ADR 0782).
  const call = vi.fn(async (method: string, params: unknown) =>
    method === "system.state" && system ? system : options.call?.(method, params),
  );
  const root = document.createElement("div");
  document.body.append(root);
  const ctx = {
    store,
    bridge: { brain: { use: vi.fn() } },
    runtime: {
      keymap: {
        onChange: () => () => {},
        bindings: () => [{ command: "desk.windows.tile", combo: "Meta+Alt+G" }],
      },
      commands: { run, has: (id: string) => commands.has(id), list: () => [] },
      notices:
        options.unread === undefined
          ? undefined
          : {
              unread: options.unread,
              onChange: (l: () => void) => {
                listener = l;
                return () => {};
              },
            },
      ready: Promise.resolve(),
      settings: {
        get: (key: string) => (key === EDGES ? (options.edges ?? "all") : undefined),
        onChange: () => () => {},
      },
    },
    keyOf,
    wall: () => NOW,
    tr,
    ...(options.started ? { started: options.started } : {}),
  } as unknown as ShellCtx;
  const dispose = mountRail(root, ctx, { call } as never);
  return { root, store, run, call, told: () => listener?.(), dispose };
}

export const parts = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>(".rail > :not(.bar-name)")].map(
    (part) => part.dataset.rail ?? part.getAttribute("role"),
  );
export const tileOf = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLButtonElement>(`[data-rail="${id}"]`);
export const card = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLElement>(`[data-popover="${id}"]`);
