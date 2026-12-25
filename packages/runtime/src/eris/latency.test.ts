import { describe, expect, test } from "vitest";
import { KEPT, LATENCY_KEY, latencyLog, runsOf, segmentsOf, summaryOf } from "./latency";

function store() {
  const values = new Map<string, unknown>();
  return {
    values,
    get: async <T>(key: string) => values.get(key) as T | undefined,
    set: async (key: string, value: unknown) => {
      values.set(key, structuredClone(value));
    },
  };
}

describe("the times to her first sound", () => {
  test("keeps the last 20 runs with ack and answer apart", async () => {
    const s = store();
    let clock = 1000;
    const log = latencyLog(s, () => clock++);
    await Promise.all(
      Array.from({ length: KEPT + 5 }, (_, i) =>
        log.add(
          i % 2
            ? { ack: 300 + i, answer: 900 + i, approximate: false }
            : { answer: 700 + i, approximate: i === 24 },
        ),
      ),
    );
    const runs = await log.runs();
    expect(runs).toHaveLength(KEPT);
    // The oldest five were dropped; the newest is last.
    expect(runs[0]).toEqual({ at: 1005, ack: 305, answer: 905, approximate: false });
    expect(runs.at(-1)).toEqual({ at: 1024, answer: 724, approximate: true });
    expect((s.values.get(LATENCY_KEY) as unknown[]).length).toBe(KEPT);
    const summary = summaryOf(runs);
    expect(summary.runs).toBe(KEPT);
    expect(summary.last).toEqual(runs.at(-1));
    // Acks only where a run had one: 305, 307, ... 323 → median 314.
    expect(summary.ack).toBe(314);
    expect(summary.answer).toBeGreaterThan(700);
  });

  test("a stored value that is not runs reads as none", () => {
    expect(runsOf(undefined)).toEqual([]);
    expect(runsOf("x")).toEqual([]);
    expect(
      runsOf([
        { at: 1, answer: "slow" },
        { at: 2, answer: 800, approximate: false },
      ]),
    ).toEqual([{ at: 2, answer: 800, approximate: false }]);
    expect(summaryOf([])).toEqual({
      last: undefined,
      ack: undefined,
      answer: undefined,
      segments: {},
      runs: 0,
      finals: { lines: 0, changed: 0 },
    });
  });

  test("keeps how the line's final words compared with what stood, and counts them (ADR 0878)", async () => {
    const s = store();
    const log = latencyLog(s, () => 1);
    await log.add({ answer: 700, approximate: false, final: "same" });
    await log.add({ answer: 710, approximate: false });
    await log.add({ answer: 720, approximate: false, final: "changed" });
    const runs = await log.runs();
    expect(runs.map((run) => run.final)).toEqual(["same", undefined, "changed"]);
    expect(summaryOf(runs).finals).toEqual({ lines: 2, changed: 1 });
    // A stored run whose comparison is not one of the two reads as none.
    expect(runsOf([{ at: 1, answer: 800, approximate: false, final: "maybe" }])).toEqual([]);
  });

  test("keeps where each turn's time went, rounded, and nothing else", async () => {
    const s = store();
    const log = latencyLog(s, () => 5);
    await log.add({
      answer: 910.4,
      approximate: false,
      stages: {
        ended: 410.2,
        heard: 530,
        asked: 530,
        first: 779.6,
        handed: 780,
        other: 3,
      } as never,
    });
    await log.add({ answer: 700, approximate: false, stages: { ended: Number.NaN, heard: 400 } });
    const [run, second] = await log.runs();
    expect(run).toEqual({
      at: 5,
      answer: 910,
      approximate: false,
      stages: { ended: 410, heard: 530, asked: 530, first: 780, handed: 780 },
    });
    // A stage that is not a time is left out; a run with none keeps no stages.
    expect(second?.stages).toEqual({ heard: 400 });
    await log.add({ answer: 650, approximate: true, stages: {} });
    expect((await log.runs()).at(-1)).toEqual({ at: 5, answer: 650, approximate: true });
  });

  test("the parts of a turn run from stage to stage, and a missing stage leaves its parts out", () => {
    expect(
      segmentsOf({
        answer: 980,
        approximate: false,
        stages: { ended: 410, heard: 530, asked: 545, first: 790, handed: 780 },
      }),
    ).toEqual({ pause: 410, words: 120, commands: 15, brain: 245, sentence: 0, voice: 200 });
    // A turn kept before stages were: no parts; one that never asked the brain: the first two.
    expect(segmentsOf({ answer: 900, approximate: false })).toEqual({});
    expect(segmentsOf({ approximate: false, stages: { ended: 400, heard: 400 } })).toEqual({
      pause: 400,
      words: 0,
    });
  });

  test("the median of each part over the runs that had it", () => {
    const summary = summaryOf([
      { at: 1, answer: 900, approximate: false },
      {
        at: 2,
        answer: 1000,
        approximate: false,
        stages: { ended: 400, heard: 500, asked: 500, first: 700, handed: 800 },
      },
      {
        at: 3,
        answer: 1300,
        approximate: false,
        stages: { ended: 800, heard: 800, asked: 810, first: 1000, handed: 1000 },
      },
    ]);
    expect(summary.segments).toEqual({
      pause: 600,
      words: 50,
      commands: 5,
      brain: 195,
      sentence: 50,
      voice: 250,
    });
    expect(summary.answer).toBe(1000);
  });

  test("a stored run whose stages are not times reads as none", () => {
    expect(runsOf([{ at: 1, answer: 800, approximate: false, stages: { ended: "x" } }])).toEqual(
      [],
    );
    expect(runsOf([{ at: 1, answer: 800, approximate: false, stages: null }])).toEqual([]);
  });
});
