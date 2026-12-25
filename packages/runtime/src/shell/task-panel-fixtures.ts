// The task panel on a test desk (task-panel.test.ts, task-panel-handed.test.ts): a store, a rail, a
// clock to set, and the brain's stop and the command runner as spies.
import { vi } from "vitest";
import type { ErisTask } from "../eris/tasks";
import type { ShellCtx } from "./context";
import { emptyState, Store } from "./state";
import { mountTaskPanel } from "./task-panel";

export const tr = (key: string, vars?: Record<string, unknown>) =>
  vars ? `${key} ${JSON.stringify(vars)}` : key;

export const task = (key: number, n: number, more: Partial<ErisTask> = {}): ErisTask => ({
  key,
  n,
  line: `request ${key}`,
  spoken: false,
  state: "running",
  startedAt: 0,
  calls: 0,
  turnId: `t${key}`,
  ...more,
});

export function mount() {
  const store = new Store(emptyState("en"));
  const root = document.createElement("div");
  const rail = document.createElement("aside");
  rail.className = "rail";
  root.append(rail);
  document.body.append(root);
  let now = 65_000;
  // 2026-12-15 10:00 on this computer's clock.
  const wall = new Date(2026, 11, 15, 10, 0).getTime();
  const stop = vi.fn(async () => true);
  const run = vi.fn(async () => undefined);
  const defined = new Map<string, { run: () => unknown }>();
  const ctx = {
    store,
    tr,
    ticker: { now: () => now },
    wall: () => wall,
    bridge: { brain: { stop } },
    runtime: {
      commands: {
        run,
        list: () => [],
        define: (id: string, command: { run: () => unknown }) => {
          defined.set(id, command);
          return () => defined.delete(id);
        },
      },
    },
  } as unknown as ShellCtx;
  const dispose = mountTaskPanel(root, ctx);
  const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s);
  return { root, store, stop, run, defined, dispose, q, at: (ms: number) => (now = ms) };
}
