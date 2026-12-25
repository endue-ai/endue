/**
 * Acceptance test of #1271 (ADR 0611): a scripted turn's first sound comes within 1 s of the
 * person's last word, the pause that ends the line included. The script: a complete line, a brain
 * whose first sentence streams in 250 ms, and a voice that sounds 200 ms after it is handed one.
 */
import { describe, expect, test } from "vitest";
import { runTurn } from "./talk-script-test";

const BUDGET_MS = 1000;

describe("the time to her first sound", () => {
  test.each(["내일 아침 일정 알려줘", "내일 아침 일정"])(
    "first sound within 1 s for %s",
    async (line) => {
      const run = await runTurn({
        line,
        stream: [{ at: 250, text: "내일은 아홉 시에 회의가 있어요. 그" }],
        endsAt: 1500,
        synthesisMs: 200,
      });
      const first = (run.sounded[0]?.at ?? Infinity) - run.last;
      expect(run.sounded.length).toBeGreaterThan(0);
      expect(first).toBeLessThanOrEqual(BUDGET_MS);
      expect(run.measured).toEqual([
        expect.objectContaining({ answer: first, approximate: false }),
      ]);
      expect(run.talk.phase).toBe("off");
    },
  );
});
