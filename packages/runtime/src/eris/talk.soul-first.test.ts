/**
 * A slow sentence shows before her voice says it: the talk shows its soul text when her voice
 * shows it, sets it to her voice when the voice says it, and still times her first sound by the
 * voice. Said by no voice, her answer was there to read when it showed.
 */
import { describe, expect, test } from "vitest";
import { runTurn } from "./talk-script-test";

const FIRST = "내일은 아홉 시에 회의가 있어요.";
const ANSWER = `${FIRST} 그`;

describe("a slow sentence's soul text first", () => {
  test("shows, then is set to her voice, and her first sound is the voice's", async () => {
    const run = await runTurn({
      line: "내일 아침 일정 알려줘",
      stream: [{ at: 250, text: ANSWER }],
      endsAt: 4000,
      synthesisMs: 2500,
      showsMs: 1200,
    });
    const shown = run.shown.filter((s) => s.text === FIRST);
    expect(shown).toHaveLength(2);
    expect((shown[1]?.at ?? 0) - (shown[0]?.at ?? 0)).toBe(2500 - 1200);
    expect(run.sounded).toEqual([{ at: shown[1]?.at, text: FIRST }]);
    const [measured] = run.measured;
    expect(measured?.approximate).toBe(false);
    expect(measured?.answer).toBe((run.sounded[0]?.at ?? 0) - run.last);
  });

  test("said by no voice, it shows once and her answer is timed from when it showed", async () => {
    const run = await runTurn({
      line: "내일 아침 일정 알려줘",
      stream: [{ at: 250, text: ANSWER }],
      endsAt: 4000,
      synthesisMs: 2500,
      showsMs: 1200,
      unvoiced: true,
    });
    const shown = run.shown.filter((s) => s.text === FIRST);
    expect(shown).toHaveLength(1);
    expect(run.sounded).toEqual([]);
    const [measured] = run.measured;
    expect(measured?.approximate).toBe(true);
    expect(measured?.answer).toBe((shown[0]?.at ?? 0) - run.last);
  });

  test("a voice that shows nothing early is timed as before", async () => {
    const run = await runTurn({
      line: "내일 아침 일정 알려줘",
      stream: [{ at: 250, text: ANSWER }],
      endsAt: 4000,
      synthesisMs: 2500,
    });
    expect(run.shown.filter((s) => s.text === FIRST)).toHaveLength(1);
    expect(run.measured[0]?.answer).toBe((run.sounded[0]?.at ?? 0) - run.last);
  });
});
