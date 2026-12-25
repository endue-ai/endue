// "오늘 어땠어?" and a missed call, answered on the desk (ADR 0666, #1319).
import { describe, expect, it } from "vitest";
import { aboutHerself, answerAboutHerself, todaySummary } from "./answer";
import { loadMetrics, METRICS_SETTING, saveMetrics } from "./count";
import { localDay, METRICS_KEY, Tally, type TallyState } from "./tally";

const T0 = new Date(2026, 11, 12, 15, 0).getTime();
const DAY_MS = 86_400_000;

function desk(lang: "ko" | "en" = "ko", settings: Record<string, unknown> = {}, stored?: unknown) {
  const kept = new Map<string, unknown>(stored ? [[METRICS_KEY, stored]] : []);
  return {
    kept,
    ctx: {
      wall: () => T0,
      store: { get: () => ({ lang }) },
      bridge: {
        storage: {
          get: async (key: string) => kept.get(key),
          set: async (key: string, value: unknown) => void kept.set(key, value),
        },
      },
      runtime: { settings: { get: (key: string) => settings[key] } },
    },
  };
}

const today = (counts: Record<string, number>, times: number[] = []) => {
  const t = new Tally();
  for (const [name, n] of Object.entries(counts)) t.count(name as never, localDay(T0), n);
  for (const ms of times) t.time("first-sound", localDay(T0), ms);
  t.count("request.done", localDay(T0 - DAY_MS), 50);
  return t;
};

describe("how she did, asked in words", () => {
  it("hears the question in the desk's languages", () => {
    for (const line of [
      "오늘 어땠어?",
      "오늘 어땠어요",
      "How did you do today?",
      "今日はどうだった？",
      "今天怎么样？",
      "Comment ça s'est passé aujourd'hui ?",
      "Wie war heute?",
    ])
      expect(aboutHerself(line), line).toBe("today");
    for (const line of [
      "아까 불렀는데 못 들었어?",
      "I called you!",
      "呼んだのに",
      "Ich habe dich gerufen",
    ])
      expect(aboutHerself(line), line).toBe("missed");
    for (const line of ["오늘 일정 어때?", "how did the build go", "", "불러줘"])
      expect(aboutHerself(line), line).toBeNull();
  });

  it("sums up today in at most three sentences", () => {
    const t = today(
      { "request.done": 11, "request.failed": 1, "wake.false": 2, "feed.said": 4, "feed.taken": 1 },
      [700, 800, 900],
    );
    expect(todaySummary(t, T0, "ko")).toBe(
      "오늘은 부탁 12개 중 11개를 끝냈어요. 대답은 보통 0.8초쯤에 시작했어요. 부르지 않았는데 2번 깼어요.",
    );
    expect(todaySummary(today({ "request.done": 1, "wake.missed": 1 }), T0, "en")).toBe(
      "Today I finished 1 of 1 request. You told me I missed one call.",
    );
    expect(todaySummary(today({ "feed.said": 3, "feed.taken": 2 }), T0, "ko")).toBe(
      "먼저 말씀드린 3개 중 2개를 받아 주셨어요.",
    );
    expect(todaySummary(new Tally(), T0, "ko")).toBe("오늘은 아직 셀 만한 일이 없었어요.");
    expect(todaySummary(t, T0, "ko", false)).toBe("기록을 꺼 두셔서 오늘 숫자는 없어요.");
  });

  it("answers the question from the kept tally, and says when counting is off", async () => {
    const day = localDay(T0);
    const stored = { version: 1, days: { [day]: { counts: { "request.done": 2 }, ms: {} } } };
    expect(await answerAboutHerself(desk("ko", {}, stored).ctx, "오늘 어땠어?")).toBe(
      "오늘은 부탁 2개 중 2개를 끝냈어요.",
    );
    const off = desk("ko", { [METRICS_SETTING]: false }, stored);
    expect(await answerAboutHerself(off.ctx, "오늘 어땠어?")).toBe(
      "기록을 꺼 두셔서 오늘 숫자는 없어요.",
    );
    expect(answerAboutHerself(off.ctx, "메일 확인해줘")).toBeUndefined();
  });

  it("counts a missed call the person tells her about", async () => {
    const d = desk("ko");
    expect(await answerAboutHerself(d.ctx, "아까 불렀는데 못 들었어?")).toBe(
      "못 들어서 죄송해요. 적어 둘게요.",
    );
    await loadMetrics(d.ctx);
    await saveMetrics(d.ctx);
    const kept = d.kept.get(METRICS_KEY) as TallyState;
    expect(kept.days[localDay(T0)]?.counts["wake.missed"]).toBe(1);
  });
});
