// The core's command log feeds the habits, and a yes makes the routine (ADR 0628, #1285).
import { afterEach, describe, expect, it } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { HABITS_KEY, MAKE_HABIT, watchHabits } from "./habit-source";
import type { FeedItem } from "./types";

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
/** December 2026: the 14th is a Monday. */
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).getTime();

const MAIL = "endue.mail.open";
const CAL = "endue.calendar.open";
const TIDY = "desk.windows.tidy";
const NOTES = "endue.notes.open";
const READ = "endue.mail.list";
const DEL = "endue.files.delete";
const PALETTE = "desk.palette.open";
const SEND = "endue.mail.send";

const COMMANDS = [
  { id: MAIL, title: "메일 열기", provider: "endue.mail", agent: true },
  { id: CAL, title: "캘린더 열기", provider: "endue.calendar", agent: true },
  { id: TIDY, title: "창 정리", provider: "desk", agent: true },
  { id: NOTES, title: "노트 열기", provider: "endue.notes", agent: true },
  { id: READ, title: "메일 목록", provider: "endue.mail", agent: true, readOnly: true },
  { id: DEL, title: "파일 지우기", provider: "endue.files", agent: true, irreversible: true },
  { id: PALETTE, title: "팔레트", provider: "desk" },
  {
    id: SEND,
    title: "메일 보내기",
    provider: "endue.mail",
    agent: true,
    argsSchema: { type: "object", required: ["to"], properties: { to: { type: "string" } } },
  },
];

interface Invocation {
  invocationId: string;
  id: string;
  caller: string;
  provider: string;
  at: string;
  durationMs: number;
  ok: boolean;
}

const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
});

function desk(options: { on?: boolean; routines?: unknown[]; kept?: unknown } = {}) {
  const store = new Store(emptyState("ko"));
  let wall = at(14, 8);
  const kept = new Map<string, unknown>();
  if (options.kept) kept.set(HABITS_KEY, options.kept);
  const taken: FeedItem[] = [];
  const looks: (() => void)[] = [];
  const log: Invocation[] = [];
  const calls: string[] = [];
  const set: { routine: Record<string, unknown> }[] = [];
  const defined = new Map<string, { run: (args: unknown) => unknown }>();
  let n = 0;
  const run = (id: string, caller: string, when: number, ok = true) =>
    log.push({
      invocationId: `i${++n}`,
      id,
      caller,
      provider: "x",
      at: new Date(when).toISOString(),
      durationMs: 5,
      ok,
    });
  const core = {
    call: async (method: string, params: unknown) => {
      calls.push(method);
      if (method === "cmd.recent") return { invocations: log.slice(-200) };
      if (method === "cmd.list") return { commands: COMMANDS };
      if (method === "routines.list") return { routines: options.routines ?? [], held: [] };
      if (method === "routines.set") {
        const { routine } = params as { routine: Record<string, unknown> };
        set.push({ routine });
        return { routine: { routine, running: false, runsToday: 0 } };
      }
      throw new Error(method);
    },
  };
  const ctx = {
    store,
    wall: () => wall,
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
    },
    runtime: {
      commands: {
        define: (id: string, spec: { run: (args: unknown) => unknown }) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
      },
    },
  } as unknown as ShellCtx;
  const watch = watchHabits(ctx, core as never, {
    on: () => options.on !== false,
    take: (item) => taken.push(item),
    every: (_ms, look) => {
      looks.push(look);
      return () => {};
    },
  });
  offs.push(watch.stop);
  const settle = async () => {
    for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  };
  /** The person's sitting at 9:00 on `day`, with what must not count around it. */
  const morning = (day: number) => {
    run(MAIL, "desk", at(day, 9, 0));
    run(CAL, "desk", at(day, 9, 1));
    run(TIDY, "endue.launcher", at(day, 9, 2));
    run(NOTES, "eris", at(day, 9, 1));
    run(NOTES, "agent:helper", at(day, 9, 1));
    run(NOTES, "routine:morning", at(day, 9, 2));
    run(NOTES, "desk", at(day, 9, 2), false);
    for (const id of [READ, DEL, PALETTE, SEND]) run(id, "desk", at(day, 9, 3));
  };
  const look = async (when: number) => {
    wall = when;
    await settle();
    for (const l of looks) l();
    await settle();
  };
  return { watch, taken, kept, calls, set, defined, morning, look, run };
}

describe("the habits source", () => {
  it("the core's command log feeds the habits, the person's runs only", async () => {
    const d = desk();
    for (const day of [14, 15]) {
      d.morning(day);
      await d.look(at(day, 9, 10));
    }
    expect(d.taken).toEqual([]);
    d.morning(16);
    await d.look(at(16, 9, 10));
    expect(d.taken).toHaveLength(1);
    const [item] = d.taken;
    expect(item?.source).toBe("habits");
    expect(item?.importance).toBe("high");
    expect(item?.line).toBe(
      "평일 오전 9:00쯤이면 늘 이걸 하시네요: 메일 열기, 캘린더 열기 및 창 정리.",
    );
    expect(item?.step?.ask).toBe("루틴으로 만들까요?");
    expect(item?.step?.command).toBe(MAKE_HABIT);
    expect(item?.step?.args).toEqual({ key: item?.key });
    expect(item?.until).toBe(at(16, 9, 10) + 2 * 60 * MINUTE);
    // Long after the sitting it is not offered: the moment for it has passed.
    const later = desk();
    for (const day of [14, 15, 16]) later.morning(day);
    await later.look(at(16, 15));
    expect(later.taken).toEqual([]);
  });

  it("offered once: once told or declined it does not come again, and a routine that already does it holds it back", async () => {
    const told = desk();
    for (const day of [14, 15, 16]) {
      told.morning(day);
      await told.look(at(day, 9, 10));
    }
    const key = told.taken[0]?.key ?? "";
    told.watch.told(key);
    told.morning(17);
    await told.look(at(17, 9, 10));
    expect(told.taken).toHaveLength(1);

    const declined = desk();
    for (const day of [14, 15, 16]) {
      declined.morning(day);
      await declined.look(at(day, 9, 10));
    }
    declined.watch.no(key);
    await declined.look(at(16, 9, 20));
    expect((declined.kept.get(HABITS_KEY) as { declined: string[] }).declined).toEqual([key]);
    declined.morning(17);
    await declined.look(at(17, 9, 10));
    expect(declined.taken).toHaveLength(1);

    const covered = desk({
      routines: [
        {
          routine: {
            id: "morning",
            name: "아침",
            when: { at: ["09:15"], zone: "Asia/Seoul" },
            line: "…",
            allow: [MAIL, CAL, TIDY, NOTES],
            output: "notice",
            missed: "skip",
            enabled: true,
          },
          running: false,
          runsToday: 0,
        },
      ],
    });
    for (const day of [14, 15, 16]) {
      covered.morning(day);
      await covered.look(at(day, 9, 10));
    }
    expect(covered.taken).toEqual([]);
  });

  it("a yes makes the routine", async () => {
    const d = desk();
    for (const day of [14, 15, 16]) {
      d.morning(day);
      await d.look(at(day, 9, 10));
    }
    const key = d.taken[0]?.key ?? "";
    d.watch.told(key);
    const make = d.defined.get(MAKE_HABIT);
    await make?.run({ key });
    expect(d.set).toHaveLength(1);
    const routine = d.set[0]?.routine ?? {};
    expect(routine.when).toEqual({
      at: ["09:00"],
      days: ["mon", "tue", "wed", "thu", "fri"],
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    expect(routine.allow).toEqual([MAIL, CAL, TIDY]);
    for (const id of [MAIL, CAL, TIDY]) expect(routine.line).toContain(id);
    expect(routine.output).toBe("notice");
    expect(routine.missed).toBe("skip");
    expect(routine.enabled).toBe(true);
    expect(String(routine.id)).toMatch(/^[a-z0-9][a-z0-9-]{0,63}$/);
    expect(String(routine.name).length).toBeLessThanOrEqual(100);
    await expect(Promise.resolve().then(() => make?.run({ key: "habit:none" }))).rejects.toThrow();
    d.morning(17);
    await d.look(at(17, 9, 10));
    expect(d.taken).toHaveLength(1);
  });

  it("the log is kept and read back, ids and times only, for 28 days; off, nothing is read", async () => {
    const d = desk();
    d.morning(14);
    await d.look(at(14, 9, 10));
    const kept = d.kept.get(HABITS_KEY) as { log: { id: string; at: number }[] };
    expect(kept.log.map((r) => r.id)).toEqual([MAIL, CAL, TIDY]);
    for (const run of kept.log) expect(Object.keys(run).sort()).toEqual(["at", "id"]);
    // Read back by a desk started later, it counts toward the habit.
    const next = desk({ kept });
    for (const day of [15, 16]) {
      next.morning(day);
      await next.look(at(day, 9, 10));
    }
    expect(next.taken).toHaveLength(1);
    // Four weeks on, what is older is gone.
    const old = desk({ kept });
    await old.look(at(14, 9, 10) + 29 * DAY);
    expect((old.kept.get(HABITS_KEY) as { log: unknown[] }).log).toEqual([]);

    const off = desk({ on: false });
    off.morning(14);
    await off.look(at(14, 9, 10));
    expect(off.calls).not.toContain("cmd.recent");
  });
});
