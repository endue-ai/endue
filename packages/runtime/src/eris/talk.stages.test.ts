/**
 * A spoken turn keeps where its time went (ADR 0611): when, after the person's last word, the line
 * was judged over, its final words were in, it went to the brain, the brain's first words came and
 * her first sentence went to her voice. The parts add up to the time to her first sound.
 */
import { describe, expect, test } from "vitest";
import { SEGMENTS, segmentsOf } from "./latency";
import { FRAME_MS, runTurn } from "./talk-script-test";

const LINE = "내일 아침 일정 알려줘";
const ANSWER = "내일은 아홉 시에 회의가 있어요. 그";

describe("where a spoken turn's time went", () => {
  test("each stage is kept, and the parts add up to her first sound", async () => {
    const run = await runTurn({
      line: LINE,
      finalMs: 120,
      stream: [{ at: 250, text: ANSWER }],
      endsAt: 1500,
      synthesisMs: 200,
    });
    expect(run.measured).toHaveLength(1);
    const [measured] = run.measured;
    const parts = segmentsOf(measured ?? { approximate: false });
    // A complete line ends after a short pause; its final words came 120 ms after it closed.
    expect(parts.pause).toBeGreaterThanOrEqual(400);
    expect(parts.words).toBe(120);
    expect(parts.commands).toBe(0);
    // The brain's first words, to within a frame; her voice sounds 200 ms after it is handed one.
    expect(Math.abs((parts.brain ?? 0) - 250)).toBeLessThanOrEqual(FRAME_MS);
    expect(parts.voice).toBe(200);
    const sum = SEGMENTS.reduce((total, segment) => total + (parts[segment] ?? 0), 0);
    expect(sum).toBe(measured?.answer);
    expect(measured?.answer).toBe((run.sounded[0]?.at ?? 0) - run.last);
  });

  test("the desk's own commands tried on the line are a part of their own", async () => {
    const run = await runTurn({
      line: LINE,
      commandsMs: 80,
      stream: [{ at: 250, text: ANSWER }],
      endsAt: 1500,
      until: 4000,
    });
    const parts = segmentsOf(run.measured[0] ?? { approximate: false });
    expect(parts.words).toBe(0);
    expect(Math.abs((parts.commands ?? 0) - 80)).toBeLessThanOrEqual(FRAME_MS);
    expect(Math.abs((parts.brain ?? 0) - 250)).toBeLessThanOrEqual(FRAME_MS);
  });

  test("a brain that does not stream: its whole answer is its first words", async () => {
    const run = await runTurn({
      line: LINE,
      stream: [{ at: 600, text: "내일은 아홉 시에 회의가 있어요." }],
      endsAt: 600,
    });
    const parts = segmentsOf(run.measured[0] ?? { approximate: false });
    expect(Math.abs((parts.brain ?? 0) - 600)).toBeLessThanOrEqual(FRAME_MS);
    expect(parts.voice).toBe(200);
  });

  test("a turn that never reached the brain reports nothing", async () => {
    const run = await runTurn({
      line: "",
      stream: [],
      endsAt: 100,
      until: 3000,
    });
    expect(run.measured).toEqual([]);
  });
});
