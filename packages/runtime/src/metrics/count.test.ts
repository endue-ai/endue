// The counter API and the desk's commands for how Eris is doing (ADR 0666, #1319).
import { describe, expect, it, vi } from "vitest";
import { ERASE as ERASE_KEEPS, mountKeeps, READ as READ_KEEPS } from "../keeps/mount";
import { countMetric, loadMetrics, METRICS_SETTING, saveMetrics, timeMetric } from "./count";
import { ERASE, type MetricsRead, mountMetrics, READ } from "./mount";
import { COUNTS, MEASURES, TIMES } from "./names";
import { localDay, METRICS_KEY, type TallyState } from "./tally";
import targets from "./targets.json";

const T0 = new Date(2026, 11, 12, 15, 0).getTime();

function desk(settings: Record<string, unknown> = {}, stored?: unknown) {
  const kept = new Map<string, unknown>(stored ? [[METRICS_KEY, stored]] : []);
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const commands = new Map<string, { run: (args?: unknown) => unknown }>();
  const ctx = {
    wall: () => T0,
    store: { get: () => ({ lang: "ko" as const }) },
    bridge: {
      storage: {
        get: vi.fn(async (key: string) => {
          await held;
          return kept.get(key);
        }),
        set: vi.fn(async (key: string, value: unknown) => void kept.set(key, value)),
      },
    },
    runtime: {
      settings: { get: (key: string) => settings[key] },
      commands: {
        define: (id: string, spec: { run: (args?: unknown) => unknown }) => {
          commands.set(id, spec);
          return () => commands.delete(id);
        },
      },
    },
  };
  return {
    ctx,
    kept,
    release: () => release?.(),
    run: async (id: string) => commands.get(id)?.run(),
    spec: (id: string) => commands.get(id) as { agent?: { readOnly?: boolean } } | undefined,
    stored: () => kept.get(METRICS_KEY) as TallyState | undefined,
  };
}

describe("the counter API", () => {
  it("names the same counts and times as the file the script reads", () => {
    expect([...COUNTS]).toEqual(targets.counts);
    expect([...TIMES]).toEqual(targets.times);
    for (const measure of MEASURES) {
      const names =
        "time" in measure
          ? [measure.time]
          : [...measure.of, ...("over" in measure ? measure.over : [])];
      for (const name of names) expect([...COUNTS, ...TIMES]).toContain(name);
    }
  });

  it("adds what is counted before the kept tally is read, and writes it", async () => {
    const day = localDay(T0);
    const d = desk({}, { version: 1, days: { [day]: { counts: { "wake.heard": 2 }, ms: {} } } });
    countMetric(d.ctx, "wake.heard");
    timeMetric(d.ctx, "first-sound", 800);
    expect(d.stored()?.days[day]?.counts["wake.heard"]).toBe(2);
    d.release();
    await loadMetrics(d.ctx);
    await saveMetrics(d.ctx);
    expect(d.stored()?.days[day]).toEqual({
      counts: { "wake.heard": 3 },
      ms: { "first-sound": { "16": 1 } },
    });
  });

  it("writes a second after a change", async () => {
    vi.useFakeTimers();
    try {
      const d = desk();
      d.release();
      await loadMetrics(d.ctx);
      countMetric(d.ctx, "request.done");
      expect(d.ctx.bridge.storage.set).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      expect(d.stored()?.days[localDay(T0)]?.counts["request.done"]).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("counts nothing while the switch is off", async () => {
    const d = desk({ [METRICS_SETTING]: false });
    d.release();
    countMetric(d.ctx, "wake.heard");
    await loadMetrics(d.ctx);
    await saveMetrics(d.ctx);
    expect(d.stored()?.days ?? {}).toEqual({});
  });
});

describe("the desk's commands", () => {
  it("read answers each measure for 7 and 30 days, and erase forgets every count", async () => {
    const d = desk();
    d.release();
    const off = mountMetrics(d.ctx as never);
    countMetric(d.ctx, "request.done", 9);
    countMetric(d.ctx, "request.failed");
    await loadMetrics(d.ctx);
    const read = (await d.run(READ)) as MetricsRead;
    expect(read.on).toBe(true);
    const done = read.rows.find((r) => r.id === "requestsDone");
    expect(done?.week).toMatchObject({ value: 0.9, verdict: "met" });
    expect(done?.month).toMatchObject({ value: 0.9, of: 9, over: 10 });
    await d.run(ERASE);
    expect(d.stored()).toEqual({ version: 1, days: {} });
    const after = (await d.run(READ)) as MetricsRead;
    expect(after.rows.every((r) => r.month.verdict === "none")).toBe(true);
    off();
  });

  it("offers its read, and what she keeps, to agents read-only, never an erase (ADR 0667)", () => {
    const d = desk();
    d.release();
    const offs = [mountMetrics(d.ctx as never), mountKeeps(d.ctx as never, { call: vi.fn() })];
    for (const id of [READ, READ_KEEPS]) expect(d.spec(id)?.agent?.readOnly).toBe(true);
    for (const id of [ERASE, ERASE_KEEPS]) expect(d.spec(id)?.agent).toBeUndefined();
    for (const off of offs) off();
  });
});
