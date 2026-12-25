// @vitest-environment jsdom
// A whole line that only says stop, cancel or never mind (ADR 0886): while a task of hers runs it
// stops everything, as "다 멈춰" does, in the desk's six languages and with polite endings. A line
// that only holds such a word, and the same word with no task running, is not a stop.
import { expect, it, vi } from "vitest";
import { desk } from "./delegation-desk-test";
import { haltIntent, STOP_ALL, stopWord } from "./halt-intent";
import { spokenAnswer } from "./spoken";
import type { ErisTask } from "./tasks";

const STOPS = [
  "그만",
  "그만해",
  "그만해요.",
  "그만하세요",
  "그만해 줘",
  "그만해 주세요",
  "취소",
  "취소해",
  "취소해요",
  "취소해 주세요",
  "취소할게요",
  "됐어",
  "됐어요!",
  "됐습니다",
  "Stop.",
  "Cancel",
  "Cancel that, please",
  "Never mind",
  "Forget it",
  "やめて",
  "やめてください",
  "キャンセルしてください",
  "もういいです",
  "停",
  "取消",
  "算了",
  "不用了",
  "Arrête",
  "Annule, s'il te plaît",
  "Laisse tomber",
  "Stopp",
  "Abbrechen",
  "Vergiss es",
  "Hör bitte auf",
  "하지 마",
  "그거 하지 말라고!",
  "하지 마세요",
  "Don't",
  "Don't do that",
  "Stop that",
  "しないで",
  "别这样",
  "Ne fais pas ça",
  "Lass das",
];

const NOT = [
  "그만 좀 물어봐",
  "그만큼 중요해",
  "취소 버튼 눌러 줘",
  "예약 취소해 줘",
  "됐어 이제 메일 보내 줘",
  "이제 다 됐어?",
  "stop the music",
  "cancel my meeting",
  "never mind the weather, open mail",
  "予約をキャンセルして",
  "取消我的会议",
  "annule mon rendez-vous",
  "Termin abbrechen",
  "그거 하지 말고 이거 해 줘",
  "저장은 하지 마",
  "don't forget the milk",
  "stop that song",
  "保存しないで",
  "别这样写",
  "",
];

it("reads a whole stop line in six languages, and no sentence that holds the word", () => {
  for (const line of STOPS) expect(stopWord(line), line).toBe(true);
  for (const line of NOT) expect(stopWord(line), line).toBe(false);
});

it("is stop everything only while a task runs", () => {
  for (const line of STOPS) {
    expect(haltIntent(line, true), line).toBe(STOP_ALL);
    expect(haltIntent(line), line).toBeNull();
  }
  for (const line of NOT) expect(haltIntent(line, true), line).toBeNull();
  expect(haltIntent("다 멈춰")).toBe(STOP_ALL);
});

function running(n: number): ErisTask {
  return { key: n, n, line: `task ${n}`, spoken: true, state: "running", startedAt: 0, calls: 0 };
}

function answerOf(open: ErisTask[]) {
  const d = desk();
  d.store.set({ lang: "ko", erisTasks: open });
  const run = vi.fn(async () => undefined);
  Object.assign(d.ctx.runtime.commands, { run });
  const say = vi.fn(async () => ({ text: "네" }));
  Object.assign(d.ctx.bridge.brain, { say });
  const handle = { hooks: {}, step: vi.fn(), end: vi.fn() };
  const turns = { begin: vi.fn(() => handle) } as unknown as import("./turn").Turns;
  const answer = spokenAnswer(d.ctx, {
    turns,
    said: { began: vi.fn() },
    soul: { stop: vi.fn() },
    errands: { step: vi.fn(), finish: vi.fn(async () => {}) },
  });
  return { answer, run, say };
}

it("stops every task when the person says only 그만 while two run, and asks nothing", async () => {
  const { answer, run, say } = answerOf([running(1), running(2)]);
  expect((await answer("그만")).text).toBe("");
  expect(run).toHaveBeenCalledWith(STOP_ALL);
  expect(say).not.toHaveBeenCalled();
});

it("hears a sentence with the word as a line, and 그만 with nothing running is not a stop", async () => {
  const busy = answerOf([running(1)]);
  await busy.answer("그만 좀 물어봐");
  expect(busy.run).not.toHaveBeenCalledWith(STOP_ALL);
  const idle = answerOf([]);
  await idle.answer("됐어");
  expect(idle.run).not.toHaveBeenCalledWith(STOP_ALL);
});
