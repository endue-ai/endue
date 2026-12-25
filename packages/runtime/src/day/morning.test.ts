// @vitest-environment jsdom
// The Today card opens by itself once each morning, and once at any hour the first time, at a
// moment that allows it, never under an overlay; its switch turns that off and on (ADR 0813).
import type { AttentionState } from "@endue-ai/bridge";
import { afterEach, expect, it } from "vitest";
import { Attention, OPEN } from "../attention/state";
import type { CommandSpec } from "../commands";
import { SETTLE_MS } from "../feed/clear";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { DAY_APP, DAY_KEY, dueAt, type Kept, MORNING, mountDayMorning } from "./morning";

const at = (hour: number, minute = 0, day = 18) => new Date(2026, 11, day, hour, minute).getTime();
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
});

function desk(
  options: {
    now?: number;
    stored?: Kept;
    installed?: boolean;
    room?: AttentionState;
    locked?: boolean;
  } = {},
) {
  const store = new Store(emptyState("en"));
  let wall = options.now ?? at(8);
  const kept = new Map<string, unknown>(
    options.stored === undefined ? [] : [[DAY_KEY, options.stored]],
  );
  const commands = new Map<string, CommandSpec>();
  const opened: unknown[] = [];
  let tick = () => {};
  const attention = new Attention();
  if (options.room) attention.take(options.room);
  const ctx = {
    attention,
    store,
    wall: () => wall,
    tr: (key: string) => key,
    started: Promise.resolve(),
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
      screen: {
        locked: (listener: (locked: boolean) => void) => {
          listener(options.locked ?? false);
          return () => {};
        },
      },
    },
    runtime: {
      settings: { get: (_key: string, fallback?: unknown) => fallback },
      apps: {
        ready: Promise.resolve(),
        listed: () => (options.installed === false ? [] : [{ id: DAY_APP, enabled: true }]),
      },
      commands: {
        define: (id: string, spec: CommandSpec) => {
          commands.set(id, spec);
          return () => commands.delete(id);
        },
        run: async (id: string, args?: unknown) => {
          if (id === "desk.apps.open") opened.push(args);
          return commands.get(id)?.run(args ?? {}, undefined as never);
        },
      },
    },
  } as unknown as ShellCtx;
  offs.push(
    mountDayMorning(ctx, {
      every: (_ms, run) => {
        tick = run;
        return () => {};
      },
    }),
  );
  /** Let `ms` pass and look again. */
  const pass = async (ms: number) => {
    wall += ms;
    tick();
    await flush();
  };
  const overlay = (shown: boolean) => {
    document.querySelector(".desk-surface--overlay")?.remove();
    if (!shown) return;
    const section = document.createElement("section");
    section.className = "desk-surface desk-surface--overlay";
    document.body.append(section);
  };
  const switchIt = (args: unknown) => commands.get(MORNING)?.run(args, undefined as never);
  return { opened, kept, pass, overlay, switchIt, store };
}

it("is due once a day from 05:00 until noon, and the first time at any hour", () => {
  expect(dueAt({}, at(15))).toBe(true);
  expect(dueAt({ opened: "2026-12-17" }, at(4, 59))).toBe(false);
  expect(dueAt({ opened: "2026-12-17" }, at(5))).toBe(true);
  expect(dueAt({ opened: "2026-12-17" }, at(11, 59))).toBe(true);
  expect(dueAt({ opened: "2026-12-17" }, at(12))).toBe(false);
  expect(dueAt({ opened: "2026-12-18" }, at(8))).toBe(false);
  expect(dueAt({ opened: "2026-12-17", off: true }, at(8))).toBe(false);
});

it("opens the card once the desk has shown a while with no overlay, once that day", async () => {
  const { opened, kept, pass, overlay } = desk({ stored: { opened: "2026-12-17" } });
  overlay(true);
  await flush();
  await pass(SETTLE_MS * 2);
  expect(opened).toEqual([]);
  overlay(false);
  await pass(1_000);
  expect(opened).toEqual([]);
  await pass(SETTLE_MS);
  expect(opened).toEqual([{ app: DAY_APP }]);
  expect(kept.get(DAY_KEY)).toEqual({ opened: "2026-12-18" });
  await pass(60_000);
  expect(opened).toHaveLength(1);
});

it("the first time, it opens in the afternoon too; later days, only in the morning", async () => {
  const first = desk({ now: at(15) });
  await flush();
  await first.pass(SETTLE_MS);
  expect(first.opened).toEqual([{ app: DAY_APP }]);
  const later = desk({ now: at(15), stored: { opened: "2026-12-17" } });
  await flush();
  await later.pass(SETTLE_MS);
  expect(later.opened).toEqual([]);
});

it("waits while the screen is shared, a meeting runs or the person writes to Eris", async () => {
  const shared = desk({ room: { ...OPEN, active: ["sharing"] } });
  await flush();
  await shared.pass(SETTLE_MS);
  expect(shared.opened).toEqual([]);
  const locked = desk({ locked: true });
  await flush();
  await locked.pass(SETTLE_MS);
  expect(locked.opened).toEqual([]);
  const writing = desk();
  writing.store.set({ composer: { ...writing.store.get().composer, open: true, text: "hi" } });
  await flush();
  await writing.pass(SETTLE_MS);
  expect(writing.opened).toEqual([]);
});

it("never tries without the card installed", async () => {
  const { opened, kept, pass } = desk({ installed: false });
  await flush();
  await pass(SETTLE_MS);
  expect(opened).toEqual([]);
  expect(kept.has(DAY_KEY)).toBe(false);
});

it("the switch turns it off and on, and answers whether it is on", async () => {
  const { opened, kept, pass, switchIt } = desk({ stored: { opened: "2026-12-17" } });
  await flush();
  expect(await switchIt({})).toEqual({ on: true });
  expect(await switchIt({ on: false })).toEqual({ on: false });
  expect(kept.get(DAY_KEY)).toEqual({ opened: "2026-12-17", off: true });
  await pass(SETTLE_MS);
  expect(opened).toEqual([]);
  expect(await switchIt({ on: true })).toEqual({ on: true });
  await pass(SETTLE_MS);
  expect(opened).toEqual([{ app: DAY_APP }]);
});
