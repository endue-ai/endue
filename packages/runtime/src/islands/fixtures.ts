/**
 * The desk the islands' tests run on (ADR 0800): desk-wm as WebAssembly on a 1440 × 900 app, the
 * person's notes window in use, her tasks set by hand, on a clock that moves when told to, with
 * the desk's buffers (none unsaved until a test says so), and what she says and the notices the
 * desk raises kept. Only tests import this.
 */
import { Buffers } from "../buffers";
import { ManualClock } from "../clock";
import type { Helper } from "../eris/delegation";
import type { ErisTask } from "../eris/tasks";
import type { Row } from "../eris/turn-model";
import type { SurfacePlacement } from "../modes/types";
import type { NoticeInput } from "../notify";
import type { ShellCtx } from "../shell/context";
import { type CopyKey, t } from "../shell/copy";
import { emptyState, Store } from "../shell/state";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";

export const win = (id: string, more: Partial<SurfacePlacement> = {}): SurfacePlacement => ({
  id,
  app: id,
  x: 200,
  y: 200,
  w: 400,
  h: 300,
  pinned: false,
  ...more,
});

export const row = (
  app: string,
  state: Row["state"] = "working",
  more: Partial<Row> = {},
): Row => ({
  key: `app:${app}`,
  kind: "app",
  name: app,
  state,
  calls: 1,
  title: "Search",
  ...more,
});

export const task = (key: number, steps: Row[] = [], more: Partial<ErisTask> = {}): ErisTask => ({
  key,
  n: key,
  line: `request ${key}`,
  spoken: false,
  state: "running",
  startedAt: 0,
  calls: steps.length,
  steps,
  ...more,
});

export const helper = (id: string, more: Partial<Helper> = {}): Helper => ({
  id,
  batch: "b1",
  source: "local",
  agent: "claude",
  name: "Claude Code",
  task: "Compare the three price pages",
  state: "running",
  text: "",
  ...more,
});

export const tr = (key: CopyKey, vars?: Record<string, string | number>) => t("en", key, vars);

/** The desk: the person's notes window in use, no task yet. */
export async function islandDesk() {
  const store = new Store(emptyState("en"));
  const wm = testWindowManager();
  wm.connect((published) => takeDesk(store, published));
  await wm.edit([
    { op: "place", placement: win("notes") },
    { op: "focus", window: "notes" },
  ]);
  const clock = new ManualClock();
  clock.advance(1_000);
  const values = new Map<string, unknown>();
  const heard = new Set<(keys: string[]) => void>();
  const settings = {
    get: (key: string) => values.get(key),
    set: (key: string, value: unknown) => {
      values.set(key, value);
      for (const hear of heard) hear([key]);
    },
    onChange: (hear: (keys: string[]) => void) => {
      heard.add(hear);
      return () => heard.delete(hear);
    },
  };
  /** The commands the islands define, run as the palette, a key or Eris would. */
  const defined = new Map<string, { run: (args: unknown, from: unknown) => unknown }>();
  const commands = {
    define: (id: string, spec: { run: (args: unknown, from: unknown) => unknown }) => {
      defined.set(id, spec);
      return () => defined.delete(id);
    },
    has: (id: string) => defined.has(id),
    list: () => [...defined.keys()].map((id) => ({ id, title: id })),
    run: async (id: string, args: unknown = {}) => defined.get(id)?.run(args, undefined),
  };
  const buffers = new Buffers();
  /** What she said on the desk, in order. */
  const said: string[] = [];
  /** The notices the desk raised, in order. */
  const notices: NoticeInput[] = [];
  const runtime = {
    settings,
    commands,
    buffers,
    notify: (input: NoticeInput) => {
      notices.push(input);
      return input;
    },
    shortcuts: { focused: null },
    followSurface() {},
    focusSurface() {},
    apps: { unmount() {} },
  };
  const ctx = {
    store,
    wm,
    ticker: clock,
    runtime,
    tr,
    reduced: () => true,
    now: () => clock.now(),
    wall: () => clock.now(),
    eris: { say: (text: string) => said.push(text) },
  } as unknown as ShellCtx;
  /** Her tasks are `tasks` from now on. */
  const tasks = (...tasks: ErisTask[]) => store.set({ erisTasks: tasks });
  /** A window opens, as an app's does when a command reaches it closed. */
  const open = (id: string, more: Partial<SurfacePlacement> = {}) =>
    wm.edit([
      { op: "place", placement: win(id, more) },
      { op: "focus", window: id },
    ]);
  /** Where window `id` is on the canvas now. */
  const at = (id: string) => {
    const p = Object.values(store.get().wm.windows)
      .flat()
      .find((w) => w.id === id);
    return p && { x: p.x, y: p.y, w: p.w, h: p.h };
  };
  /** Let what the islands asked of the window manager settle. */
  const settle = async () => {
    for (let i = 0; i < 6; i++) await new Promise((next) => setTimeout(next, 0));
  };
  /** Window `id` holds unsaved changes from now on. */
  const unsaved = (id: string) =>
    buffers.add({ id: `${id}:draft`, name: "Draft", app: id, modified: true, surface: false });
  return {
    store,
    wm,
    ctx,
    clock,
    settings,
    commands,
    buffers,
    said,
    notices,
    tasks,
    open,
    at,
    settle,
    unsaved,
  };
}
