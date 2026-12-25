/**
 * A one-sentence answer, or an answer's last sentence, does not wait for the brain to end (ADR
 * 0611): once the brain has been quiet for `SETTLE_MS` after a sentence's end, the sentence goes to
 * her voice. A sentence that may still go on waits as before.
 */
import { describe, expect, test } from "vitest";
import { segmentsOf } from "./latency";
import { SETTLE_MS } from "./reply-stream";
import { FRAME_MS, runTurn } from "./talk-script-test";

const LINE = "내일 아침 일정 알려줘";

describe("her last sentence goes to her voice once the brain is quiet after it", () => {
  test("a one-sentence answer sounds while the brain still works", async () => {
    const run = await runTurn({
      line: LINE,
      stream: [{ at: 250, text: "내일은 아홉 시에 회의가 있어요." }],
      // A brain that uses a tool after its words ends long after them.
      endsAt: 3000,
    });
    const parts = segmentsOf(run.measured[0] ?? { approximate: false });
    expect(parts.sentence).toBeLessThanOrEqual(SETTLE_MS + 2 * FRAME_MS);
    expect(run.measured[0]?.answer).toBeLessThan(1200);
    expect(run.sounded.map((s) => s.text)).toEqual(["내일은 아홉 시에 회의가 있어요."]);
  });

  test("every sentence is said once, in order, when the last one settles first", async () => {
    const run = await runTurn({
      line: LINE,
      stream: [
        { at: 250, text: "첫째는 열 시 회의예요." },
        { at: 600, text: "첫째는 열 시 회의예요. 둘째는 점심 약속이에요." },
      ],
      endsAt: 2500,
    });
    expect(run.sounded.map((s) => s.text)).toEqual([
      "첫째는 열 시 회의예요.",
      "둘째는 점심 약속이에요.",
    ]);
    // The second sounded before the brain ended.
    expect((run.sounded[1]?.at ?? Infinity) - run.last).toBeLessThan(2500);
  });

  test("a sentence still growing is not cut", async () => {
    const run = await runTurn({
      line: LINE,
      stream: [
        { at: 250, text: "회의는 3." },
        { at: 250 + SETTLE_MS * 3, text: "회의는 3.5층에서 해요." },
        { at: 250 + SETTLE_MS * 6, text: "회의는 3.5층에서 해요. 내일은 아홉 시에" },
        { at: 250 + SETTLE_MS * 9, text: "회의는 3.5층에서 해요. 내일은 아홉 시에 만나요." },
      ],
      endsAt: 3000,
    });
    expect(run.sounded.map((s) => s.text)).toEqual([
      "회의는 3.5층에서 해요.",
      "내일은 아홉 시에 만나요.",
    ]);
  });
});
