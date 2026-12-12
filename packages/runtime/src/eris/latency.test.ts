import { describe, expect, test } from "vitest";
import { KEPT, LATENCY_KEY, latencyLog, runsOf, summaryOf } from "./latency";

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
    expect(summaryOf([])).toEqual({ last: undefined, ack: undefined, answer: undefined, runs: 0 });
  });
});
