/**
 * A spoken turn's times carry how its line's final words compared with the words that stood
 * (ADR 0878), so how often they change a line on this computer is known.
 */
import { describe, expect, test } from "vitest";
import { runTurn } from "./talk-script-test";

const TURN = {
  line: "내일 아침 일정 알려줘",
  stream: [{ at: 250, text: "내일은 아홉 시에 회의가 있어요. 그" }],
  endsAt: 1500,
};

describe("the final words with a turn's times", () => {
  test.each(["same", "changed"] as const)(
    "a line whose final words were %s says so",
    async (final) => {
      const run = await runTurn({ ...TURN, final });
      expect(run.measured).toHaveLength(1);
      expect(run.measured[0]?.final).toBe(final);
    },
  );

  test("a line whose final words have not come says nothing of them", async () => {
    const run = await runTurn({ ...TURN });
    expect(run.measured).toHaveLength(1);
    expect(run.measured[0]).not.toHaveProperty("final");
  });

  test("a line whose final words come late still says how they compared", async () => {
    const run = await runTurn({ ...TURN, finalMs: 300, final: "same" });
    expect(run.measured[0]?.final).toBe("same");
  });
});
