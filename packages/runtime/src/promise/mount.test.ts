// @vitest-environment jsdom
// Acceptance tests of #1315 (JV-18): Eris keeps promises on the desk: her commands, the book kept
// across a restart, and "할 일에도 넣어줘".
import { describe, expect, it, vi } from "vitest";
import type { CommandSpec } from "../commands";
import { baseMode } from "../modes/profiles";
import type { ModeEris } from "../modes/types";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { hubFor } from "./hub";
import { mountPromises, PROMISES_KEY } from "./mount";
import { MINUTE } from "./types";

const T0 = Date.parse("2026-12-14T05:00:00Z");

function desk(opts: { stored?: unknown; reminders?: boolean; interrupt?: string } = {}) {
  const store = new Store(emptyState("ko"));
  const eris = {
    scope: { folders: [], calendar: false, mail: false, mic: "off" },
    manner: { interrupt: opts.interrupt ?? "attention-only", voice: true, greeting: "" },
  } as ModeEris;
  store.set({ modes: [baseMode({ eris })], modeId: "base" });
  const kept = new Map<string, unknown>(opts.stored ? [[PROMISES_KEY, opts.stored]] : []);
  const defined = new Map<string, CommandSpec>();
  const looks: (() => void)[] = [];
  const shown: string[] = [];
  const aloud: string[] = [];
  let wall = T0;
  const run = vi.fn(async (_id: string, _args?: unknown) => ({}));
  const ctx = {
    store,
    wall: () => wall,
    eris: { say: (text: string) => shown.push(text), setState: () => {} },
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
    },
    runtime: {
      settings: {
        get: (key: string, fallback?: unknown) =>
          key === "desk.eris.feed.daily-limit" ? 0 : fallback,
        onChange: () => () => {},
      },
      commands: {
        define: (id: string, spec: CommandSpec) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
        has: (id: string) => id === "desk.reminders.save" && opts.reminders === true,
        run,
      },
    },
  } as unknown as ShellCtx;
  const call = vi.fn(async (method: string, _params?: unknown) => {
    if (method === "perm.request") return { granted: true };
    if (method === "data.query")
      return {
        items: [
          {
            id: "t1",
            kind: "task",
            source: { connector: "desk.reminders", instance: "default" },
            title: "milk",
            updatedAt: "2026-12-13T00:00:00Z",
            status: "open",
            raw: { listId: "L-home" },
          },
        ],
      };
    return {};
  });
  const core = { call, onEvent: () => () => {} } as never;
  const off = mountPromises(ctx, core, {
    every: (_ms, look) => {
      looks.push(look);
      return () => {};
    },
    speak: (line) => {
      aloud.push(line);
      return null;
    },
    chime: () => {},
  });
  const command = (id: string, args?: unknown) =>
    defined.get(id)?.run(args, { caller: "desk" } as never) as Promise<Record<string, unknown>>;
  return {
    ctx,
    store,
    kept,
    defined,
    shown,
    aloud,
    run,
    off,
    command,
    tick: () => {
      for (const look of looks) look();
    },
    later: (ms: number) => {
      wall += ms;
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("Eris keeps promises on the desk", () => {
  it("desk.promise.add, list, cancel and postpone are agent tools that keep the book", async () => {
    const d = desk();
    await settle();
    for (const id of ["add", "list", "cancel", "postpone"])
      expect(d.defined.get(`desk.promise.${id}`)?.agent?.description).toBeTruthy();
    expect(d.defined.get("desk.promise.list")?.agent?.readOnly).toBe(true);
    const made = await d.command("desk.promise.add", { about: "엄마한테 전화", inMinutes: 10 });
    expect(made.line).toBe("10분 뒤에 알려드릴게요.");
    const listed = (await d.command("desk.promise.list")) as {
      promises: Record<string, unknown>[];
    };
    expect(listed.promises).toHaveLength(1);
    expect(listed.promises[0]).toMatchObject({
      about: "엄마한테 전화",
      left: 600,
      label: "‘엄마한테 전화’ 알림",
    });
    const moved = await d.command("desk.promise.postpone", { minutes: 5 });
    expect(moved.due).toBe(new Date(T0 + 15 * MINUTE).toISOString());
    const event = await d.command("desk.promise.add", { on: "meeting-end", about: "자료 보내기" });
    expect(event.line).toBe("회의 끝나면 말씀드릴게요.");
    expect((await d.command("desk.promise.add", { about: "x" })).line).toContain("언제");
    await d.command("desk.promise.cancel", { id: made.id });
    const after = (await d.command("desk.promise.list")) as { promises: unknown[] };
    expect(after.promises).toHaveLength(1);
    // The talk line reaches the same book through the hub.
    expect(await hubFor(d.store).keeper?.answer("5분 타이머")).toBe("5분 타이머 시작할게요.");
    expect(hubFor(d.store).keeper?.answer("오늘 날씨 어때")).toBeUndefined();
  });

  it("what was kept comes back after a restart and a promise due while the desk was closed is said at start", async () => {
    const first = desk();
    await settle();
    await first.command("desk.promise.add", { about: "빨래 꺼내라고", inMinutes: 1 });
    await first.command("desk.promise.add", { about: "회의 준비", inMinutes: 60 });
    first.off();
    const stored = first.kept.get(PROMISES_KEY);
    const second = desk({ stored, interrupt: "none" });
    await settle();
    second.later(2 * MINUTE);
    second.tick();
    // Said aloud, though her manner never speaks first and the feed's daily limit is 0.
    expect(second.aloud).toEqual(["빨래 꺼내라고 하셨던 시간이에요."]);
    expect(second.shown).toContain("빨래 꺼내라고 하셨던 시간이에요.");
    const listed = (await second.command("desk.promise.list")) as { promises: { about: string }[] };
    expect(listed.promises.map((p) => p.about)).toEqual(["회의 준비"]);
    // The HUD hears the timers that run.
    await second.command("desk.promise.add", { inMinutes: 3, timer: true });
    second.tick();
    expect(
      hubFor(second.store)
        .timers()
        .map((t) => t.label),
    ).toEqual(["3분 타이머"]);
  });

  it("todo also saves an OS reminder with desk.reminders.save when it exists, and says so when it cannot", async () => {
    const d = desk({ reminders: true });
    await settle();
    const made = await d.command("desk.promise.add", {
      about: "보고서 내기",
      inMinutes: 30,
      todo: true,
    });
    expect(made.line).toBe("30분 뒤에 알려드릴게요. 할 일에도 넣었어요.");
    expect(d.run).toHaveBeenCalledWith("desk.reminders.save", {
      list: "L-home",
      changes: [{ do: "add", title: "보고서 내기", due: new Date(T0 + 30 * MINUTE).toISOString() }],
    });
    const none = desk({ reminders: false });
    await settle();
    const failed = await none.command("desk.promise.add", { about: "x", inMinutes: 5, todo: true });
    expect(failed.line).toBe("5분 뒤에 알려드릴게요. 미리 알림에는 넣지 못했어요.");
  });
});
