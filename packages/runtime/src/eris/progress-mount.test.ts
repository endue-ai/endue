// @vitest-environment jsdom
/**
 * Acceptance tests of #1322 (JV-25) on the desk: the brain tells its plan with desk.eris.progress
 * (an agent tool that changes nothing), progress lines follow the attention state (shown, not
 * spoken, in a meeting or while the person types to her) and the settings, a line said aloud is told
 * to the room as said first (#1390), "어디까지 했어?" typed is answered on her card while she works,
 * and the routine runs the person started are followed.
 */
import type { AttentionState, BridgeEvent } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { OPEN } from "../attention/state";
import type { CommandSpec } from "../commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { asksFor } from "./asks";
import { offersFor } from "./offer";
import { followRoutineRuns, mountProgress, tellProgress } from "./progress-mount";

function desk(settings: Record<string, unknown> = {}) {
  const store = new Store(emptyState("ko"));
  let now = 0;
  let attention: AttentionState = OPEN;
  const values = new Map(Object.entries(settings));
  const defined = new Map<string, CommandSpec>();
  const said: string[] = [];
  const first: [string, number][] = [];
  const ctx = {
    store,
    wall: () => now,
    ticker: { now: () => now },
    attention: {
      now: () => attention,
      spoke: (line: string, at: number) => first.push([line, at]),
    },
    eris: { say: (text: string) => said.push(text), setState: () => {} },
    runtime: {
      settings: {
        get: (key: string, fallback?: unknown) => (values.has(key) ? values.get(key) : fallback),
        onChange: () => () => {},
      },
      commands: {
        define: vi.fn((id: string, spec: CommandSpec) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        }),
      },
    },
  } as unknown as ShellCtx;
  let running = true;
  let tick = () => {};
  const spoken: string[] = [];
  const told: string[] = [];
  const cards: unknown[] = [];
  const mounted = mountProgress(ctx, {
    card: { running: () => running, at: () => undefined, progress: (v) => cards.push(v) },
    speak: (line) => {
      spoken.push(line);
      return { stop: () => {} };
    },
    show: (line) => said.push(line),
    announce: (line) => told.push(line),
    every: (_ms, run) => {
      tick = run;
      return () => {};
    },
  });
  const at = (ms: number) => {
    now = ms;
    tick();
  };
  return {
    ctx,
    store,
    mounted,
    defined,
    said,
    spoken,
    told,
    first,
    cards,
    at,
    meeting: () => {
      attention = { ...OPEN, active: ["meeting"], voice: false };
    },
    stop: () => {
      running = false;
    },
  };
}

describe("desk.eris.progress", () => {
  it("is an agent tool that changes nothing and sets the plan of the task in flight", async () => {
    const d = desk();
    const spec = d.defined.get("desk.eris.progress");
    expect(spec?.agent?.readOnly).toBe(true);
    expect(spec?.agent?.description).toMatch(/three or more steps/);
    expect(spec?.run({ total: 3 }, {} as never)).toEqual({ shown: false });
    d.mounted.board.begin(false);
    expect(spec?.run({ total: 3, done: 1, step: "메일 정리" }, {} as never)).toEqual({
      shown: true,
    });
    expect(d.cards.at(-1)).toEqual({ text: "3개 중 1개 · 33% · 메일 정리", percent: 33 });
  });

  it("drops the percentage and the voice as the settings say", () => {
    const d = desk({ "desk.eris.progress.percent": false, "desk.eris.progress.voice": false });
    d.mounted.board.begin(true);
    d.mounted.board.plan({ total: 2, done: 0 });
    expect(d.cards.at(-1)).toEqual({ text: "2개 중 0개" });
    d.at(9000);
    expect(d.spoken).toEqual([]);
    expect(d.told).toEqual(["2개 중 1번째 하는 중이에요."]);
  });
});

describe("the room and the person", () => {
  it("shows the line, not speaks it, in a meeting", () => {
    const d = desk();
    d.mounted.board.begin(true);
    d.meeting();
    d.at(9000);
    expect(d.spoken).toEqual([]);
    expect(d.told).toEqual(["조금만 더 기다려 주세요."]);
  });

  it("shows the line while the person types to her", () => {
    const d = desk();
    d.store.set({ composer: { ...d.store.get().composer, open: true, text: "그리고" } });
    d.mounted.board.begin(true);
    d.at(9000);
    expect(d.spoken).toEqual([]);
  });

  it("waits while her offer waits for an answer", () => {
    const d = desk();
    offersFor(d.store).ask({
      id: "o",
      until: 60_000,
      yes: () => {},
      no: () => {},
      later: () => {},
    });
    d.mounted.board.begin(true);
    d.at(9000);
    expect(d.spoken).toEqual([]);
    expect(d.told).toEqual([]);
  });
});

describe("a line she says first", () => {
  it("tells the room when a progress line is said aloud, not when it is only shown", () => {
    const d = desk();
    d.mounted.board.begin(true);
    d.at(9000);
    expect(d.spoken).toEqual(["조금만 더 기다려 주세요."]);
    expect(d.first).toEqual([["조금만 더 기다려 주세요.", 9000]]);
    const m = desk();
    m.mounted.board.begin(true);
    m.meeting();
    m.at(9000);
    expect(m.told).toEqual(["조금만 더 기다려 주세요."]);
    expect(m.first).toEqual([]);
  });
});

describe("her question first", () => {
  it("says nothing while her question waits in front of the person", () => {
    const d = desk();
    const asks = asksFor(d.store);
    const ask = { id: "approval:a1", kind: "approval", tier: 2, line: "보낼까요?" } as const;
    asks.add(ask);
    asks.put(ask);
    d.mounted.board.begin(true);
    d.at(9000);
    expect(d.spoken).toEqual([]);
    asks.drop("approval:a1");
    d.at(10_000);
    expect(d.spoken).toEqual(["조금만 더 기다려 주세요."]);
  });
});

describe('a typed "어디까지 했어?"', () => {
  it("is answered on her card while she works, else as her line", () => {
    const d = desk();
    expect(tellProgress(d.ctx, "어디까지 했어?")).toBe(false);
    d.mounted.board.begin(false);
    d.mounted.board.plan({ total: 2, done: 1 });
    d.at(4000);
    expect(tellProgress(d.ctx, "어디까지 했어?")).toBe(true);
    expect(d.said).toEqual([]);
    expect(d.told.at(-1)).toBe("2개 중 1개 했어요, 50%예요. 4초째예요.");
    d.mounted.board.end();
    d.stop();
    expect(tellProgress(d.ctx, "how far along?")).toBe(true);
    expect(d.said).toEqual(["방금 끝났어요."]);
  });
});

describe("routine runs", () => {
  it("follows the ones the person started from routines.changed", () => {
    const d = desk();
    d.stop();
    let listener: (event: BridgeEvent) => void = () => {};
    const off = followRoutineRuns(d.ctx, {
      onEvent: (l) => {
        listener = l;
        return () => {};
      },
    });
    const run = {
      runId: "r",
      routineId: "a",
      name: "아침 정리",
      start: "person",
      state: "running",
    };
    listener({
      event: "routines.changed",
      data: { run: { ...run, startedAt: "", calls: 0, did: [], waits: [] } },
    } as BridgeEvent);
    d.at(9000);
    expect(d.said).toEqual(["‘아침 정리’ 루틴 1단계째 하는 중이에요."]);
    off();
  });
});
