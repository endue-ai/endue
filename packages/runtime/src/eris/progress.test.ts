/**
 * Acceptance tests of #1322 (JV-25): how far along Eris is, in one short line at milestones. A plan
 * of three steps reads "세 개 중 두 번째" as "3개 중 2번째", the last of them "거의 다 됐어요"; the work
 * she handed off counts what ended; a step in words or where she is when no count is known. The
 * first line waits 8 s, then at most one per interval, never the same milestone or line twice. The
 * count and percentage are what her card and HUD show; "어디까지 했어?" is heard in six languages.
 */
import { describe, expect, it } from "vitest";
import {
  AFTER_MS,
  answerOf,
  asksProgress,
  keyOf,
  lineOf,
  mergePlan,
  milestoneOf,
  Pacer,
  planOf,
  shownOf,
  standing,
} from "./progress";

describe("the plan the brain gives", () => {
  it("is made safe: whole counts, done within total, short step words", () => {
    expect(planOf({ total: 3.7, done: 9, step: "  메일\n정리 " })).toEqual({
      total: 3,
      done: 3,
      step: "메일 정리",
    });
    expect(planOf({ total: -1, done: "2", step: 4 })).toEqual({});
    expect(planOf({ step: "x".repeat(200) }).step).toHaveLength(80);
  });

  it("keeps what a newer word leaves out", () => {
    expect(mergePlan({ total: 3, done: 0, step: "a" }, { done: 1 })).toEqual({
      total: 3,
      done: 1,
      step: "a",
    });
  });
});

describe("how far along", () => {
  it("is a count and a percentage when the steps are known", () => {
    expect(standing({ plan: { total: 3, done: 2, step: "보내기" } })).toEqual({
      done: 2,
      total: 3,
      percent: 67,
      step: "보내기",
    });
    expect(standing({ handed: { over: 1, total: 4 }, at: "Mail" })).toEqual({
      done: 1,
      total: 4,
      percent: 25,
      step: "Mail",
    });
    expect(standing({ at: "Safari" })).toEqual({ step: "Safari" });
  });

  it("shows as the count, the percentage and the step, the percentage only when on", () => {
    const s = standing({ plan: { total: 3, done: 1, step: "메일 정리" } });
    expect(shownOf("ko", s, true)).toBe("3개 중 1개 · 33% · 메일 정리");
    expect(shownOf("ko", s, false)).toBe("3개 중 1개 · 메일 정리");
    expect(shownOf("ko", standing({ at: "Safari" }), true, "Safari")).toBe("");
  });
});

describe("the line a milestone comes to", () => {
  it("says the step of how many, and almost done at the last", () => {
    const of = milestoneOf({ plan: { total: 3, done: 1 } });
    expect(lineOf("ko", of)).toBe("3개 중 2번째 하는 중이에요.");
    expect(lineOf("ko", milestoneOf({ plan: { total: 3, done: 1, step: "메일 정리" } }))).toBe(
      "3개 중 2번째, 메일 정리 중이에요.",
    );
    expect(lineOf("ko", milestoneOf({ plan: { total: 3, done: 2 } }))).toBe("거의 다 됐어요.");
    expect(lineOf("en", milestoneOf({ plan: { total: 4, done: 0, step: "reading" } }))).toBe(
      "Step 1 of 4: reading.",
    );
  });

  it("counts the handed-off work, then the step in words, where she is, or that she is on it", () => {
    expect(lineOf("ko", milestoneOf({ handed: { over: 1, total: 3 } }))).toBe(
      "맡긴 일 3개 중 1개 끝났어요.",
    );
    expect(lineOf("ko", milestoneOf({ plan: { step: "표 만들기" } }))).toBe("표 만들기 중이에요.");
    expect(lineOf("ko", milestoneOf({ at: "Safari" }))).toBe("Safari에서 하는 중이에요.");
    expect(lineOf("ko", milestoneOf({}))).toBe("조금만 더 기다려 주세요.");
  });

  it("has a key per milestone", () => {
    expect(keyOf(milestoneOf({ plan: { total: 3, done: 1 } }))).toBe("of:2/3");
    expect(keyOf(milestoneOf({ plan: { total: 3, done: 2 } }))).toBe("almost");
  });
});

describe("when a line is due", () => {
  const every = 15_000;
  const first = milestoneOf({ plan: { total: 3, done: 0 } });
  const second = milestoneOf({ plan: { total: 3, done: 1 } });

  it("waits 8 s, then at most one line per interval", () => {
    const p = new Pacer(0);
    expect(p.due(AFTER_MS - 1, first, "a", every)).toBe(false);
    expect(p.due(AFTER_MS, first, "a", every)).toBe(true);
    p.said(AFTER_MS, first, "a");
    expect(p.due(AFTER_MS + every - 1, second, "b", every)).toBe(false);
    expect(p.due(AFTER_MS + every, second, "b", every)).toBe(true);
  });

  it("never says the same milestone or the same line twice", () => {
    const p = new Pacer(0);
    p.said(AFTER_MS, first, "a");
    expect(p.due(60_000, first, "a", every)).toBe(false);
    p.said(60_000, second, "b");
    expect(p.due(120_000, first, "a", every)).toBe(false);
  });
});

describe('"how far along?"', () => {
  it("is heard in the desk's six languages, and not inside a longer request", () => {
    for (const line of [
      "어디까지 했어?",
      "얼마나 됐어",
      "how far along are you?",
      "どこまで進んだ？",
      "进度怎么样",
      "Où en es-tu ?",
      "Wie weit bist du?",
    ])
      expect(asksProgress(line), line).toBe(true);
    expect(asksProgress("오늘 날씨 알려 줘")).toBe(false);
    expect(
      asksProgress("어디까지 했는지 보고서로 정리해서 팀 채널에 올리고 메일로도 보내 줘"),
    ).toBe(false);
  });

  it("is answered with the count, the percentage, the step and the time", () => {
    expect(answerOf("ko", { plan: { total: 4, done: 1, step: "표 만들기" } }, 21.4)).toBe(
      "4개 중 1개 했어요, 25%예요. 표 만들기 중이에요. 21초째예요.",
    );
    expect(answerOf("ko", { at: "Safari" }, 9)).toBe("Safari에서 하는 중이에요. 9초째예요.");
  });
});
