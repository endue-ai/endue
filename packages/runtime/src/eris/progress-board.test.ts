/**
 * Acceptance tests of #1322 (JV-25): while a task of Eris's runs longer than 8 s she says how far
 * along she is at milestones, at most once per interval: aloud when the line came by voice and her
 * voice is free, on her card and HUD when typed or while the room holds her voice. Her card and HUD
 * show the count and percentage with a bar when the steps are known. A question waiting for the
 * person goes first; her answer ends the lines. "어디까지 했어?" is answered without stopping the
 * work. The work she handed off and the routine runs the person started get lines too.
 */
import { describe, expect, it } from "vitest";
import type { Helper } from "./delegation";
import { ProgressBoard, type ProgressView } from "./progress-board";

function setup(over: { running?: boolean; at?: string } = {}) {
  let now = 0;
  let running = over.running ?? true;
  let free = true;
  let waiting = false;
  let percent = true;
  let voice = true;
  const spoken: string[] = [];
  const stopped: string[] = [];
  const shown: string[] = [];
  const told: string[] = [];
  const card: Array<ProgressView | null> = [];
  const hud: Array<ProgressView | null> = [];
  const board = new ProgressBoard({
    lang: () => "ko",
    now: () => now,
    voice: () => voice,
    everyMs: () => 15_000,
    percent: () => percent,
    card: { running: () => running, at: () => over.at, progress: (v) => card.push(v) },
    hud: { progress: (v) => hud.push(v) },
    voiceFree: () => free,
    waiting: () => waiting,
    speak: (line) => {
      spoken.push(line);
      return { stop: () => stopped.push(line) };
    },
    show: (line) => shown.push(line),
    announce: (line) => told.push(line),
  });
  const at = (ms: number) => {
    now = ms;
    board.tick();
  };
  return {
    board,
    at,
    spoken,
    stopped,
    shown,
    told,
    card,
    hud,
    set: {
      running: (v: boolean) => {
        running = v;
      },
      free: (v: boolean) => {
        free = v;
      },
      waiting: (v: boolean) => {
        waiting = v;
      },
      percent: (v: boolean) => {
        percent = v;
      },
      voice: (v: boolean) => {
        voice = v;
      },
    },
  };
}

const helper = (id: string, state: Helper["state"]): Helper =>
  ({ id, batch: "b1", name: id, state, text: "", source: "local", agent: id, task: "t" }) as Helper;

describe("a spoken turn", () => {
  it("says one line past 8 s, then one per milestone at most every 15 s", () => {
    const t = setup();
    t.board.begin(true);
    t.board.plan({ total: 3, done: 0, step: "메일 정리" });
    t.at(7999);
    expect(t.spoken).toEqual([]);
    t.at(8000);
    expect(t.spoken).toEqual(["3개 중 1번째, 메일 정리 중이에요."]);
    t.board.plan({ done: 1, step: "답장 쓰기" });
    t.at(20_000);
    expect(t.spoken).toHaveLength(1);
    t.at(23_000);
    expect(t.spoken.at(-1)).toBe("3개 중 2번째, 답장 쓰기 중이에요.");
    t.at(60_000);
    expect(t.spoken).toHaveLength(2);
    t.board.plan({ done: 2 });
    t.at(61_000);
    expect(t.spoken.at(-1)).toBe("거의 다 됐어요.");
  });

  it("only shows the line while the room holds her voice or the voice setting is off", () => {
    const t = setup();
    t.board.begin(true);
    t.set.free(false);
    t.at(9000);
    expect(t.spoken).toEqual([]);
    expect(t.told).toEqual(["조금만 더 기다려 주세요."]);
    t.set.free(true);
    t.set.voice(false);
    t.board.plan({ total: 2, done: 0 });
    t.at(30_000);
    expect(t.spoken).toEqual([]);
    expect(t.told.at(-1)).toBe("2개 중 1번째 하는 중이에요.");
  });

  it("lets a question waiting for the person go first", () => {
    const t = setup();
    t.board.begin(true);
    t.set.waiting(true);
    t.at(9000);
    expect(t.spoken).toEqual([]);
    t.set.waiting(false);
    t.at(10_000);
    expect(t.spoken).toEqual(["조금만 더 기다려 주세요."]);
  });

  it("says on her card and HUD that she waits for the person while a question of hers waits", () => {
    const t = setup();
    t.board.begin(true);
    t.at(9000);
    expect(t.card.at(-1)?.text).toBe("조금만 더 기다려 주세요.");
    t.set.waiting(true);
    t.at(12_000);
    expect(t.card.at(-1)?.text).toBe("답을 기다리고 있어요.");
    expect(t.hud.at(-1)?.text).toBe("답을 기다리고 있어요.");
    t.set.waiting(false);
    t.at(13_000);
    expect(t.card.at(-1)?.text).not.toBe("답을 기다리고 있어요.");
  });

  it("stops the line and says no more once her answer begins", () => {
    const t = setup();
    t.board.begin(true);
    t.at(9000);
    t.board.answering();
    expect(t.stopped).toEqual(["조금만 더 기다려 주세요."]);
    t.board.plan({ total: 3, done: 1 });
    t.at(40_000);
    expect(t.spoken).toHaveLength(1);
  });
});

describe("a typed turn", () => {
  it("shows the count, percentage and step on her card and HUD, and never speaks", () => {
    const t = setup();
    t.board.begin(false);
    t.board.plan({ total: 3, done: 1, step: "메일 정리" });
    expect(t.card.at(-1)).toEqual({ text: "3개 중 1개 · 33% · 메일 정리", percent: 33 });
    expect(t.hud.at(-1)).toEqual(t.card.at(-1));
    t.at(9000);
    expect(t.spoken).toEqual([]);
    expect(t.told).toEqual(["3개 중 2번째, 메일 정리 중이에요."]);
    t.set.percent(false);
    t.at(9500);
    expect(t.card.at(-1)).toEqual({ text: "3개 중 1개 · 메일 정리" });
  });

  it("shows the last line on her card when no count is known", () => {
    const t = setup({ at: "Safari" });
    t.board.begin(false);
    t.at(9000);
    expect(t.told).toEqual(["Safari에서 하는 중이에요."]);
    expect(t.card.at(-1)).toEqual({ text: "Safari에서 하는 중이에요." });
  });
});

describe('"어디까지 했어?"', () => {
  it("is answered on her card while the turn runs, and the work goes on", () => {
    const t = setup();
    t.board.begin(false);
    t.board.plan({ total: 4, done: 1, step: "표 만들기" });
    t.at(21_000);
    const asked = t.board.asked("어디까지 했어?");
    expect(asked).toEqual({
      line: "4개 중 1개 했어요, 25%예요. 표 만들기 중이에요. 21초째예요.",
      shown: true,
    });
    expect(t.card.at(-1)?.text).toBe(asked?.line);
    t.at(28_000);
    expect(t.card.at(-1)?.text).toBe("4개 중 1개 · 25% · 표 만들기");
  });

  it("says a task just finished, and is not this question when nothing ran", () => {
    const t = setup();
    expect(t.board.asked("어디까지 했어?")).toBeUndefined();
    t.board.begin(true);
    t.board.end();
    expect(t.board.asked("어디까지 했어?")).toEqual({ line: "방금 끝났어요.", shown: false });
    expect(t.board.asked("날씨 알려 줘")).toBeUndefined();
  });
});

describe("work that goes on after her answer", () => {
  it("counts the handed-off tasks as they end, an interval after her answer, as her line", () => {
    const t = setup();
    t.board.begin(true);
    t.board.work([helper("a", "running"), helper("b", "running")]);
    t.at(5000);
    t.board.end();
    t.set.running(false);
    t.at(19_999);
    expect(t.shown).toEqual([]);
    t.at(20_000);
    expect(t.spoken).toEqual(["맡긴 일 2개 중 0개 끝났어요."]);
    expect(t.shown).toEqual(["맡긴 일 2개 중 0개 끝났어요."]);
    t.board.work([helper("a", "done"), helper("b", "running")]);
    t.at(35_000);
    expect(t.shown.at(-1)).toBe("맡긴 일 2개 중 1개 끝났어요.");
    t.board.work([helper("a", "done"), helper("b", "done")]);
    t.at(60_000);
    expect(t.shown).toHaveLength(2);
  });

  it("follows a routine run the person started, not one its time started", () => {
    const t = setup({ running: false });
    t.board.run({ runId: "r1", name: "아침 정리", state: "running", calls: 0, start: "person" });
    t.board.run({ runId: "r2", name: "야간", state: "running", calls: 0, start: "time" });
    t.at(9000);
    expect(t.shown).toEqual(["‘아침 정리’ 루틴 1단계째 하는 중이에요."]);
    expect(t.spoken).toEqual([]);
    t.board.run({ runId: "r1", name: "아침 정리", state: "running", calls: 2, start: "person" });
    t.at(25_000);
    expect(t.shown.at(-1)).toBe("‘아침 정리’ 루틴 3단계째 하는 중이에요.");
    t.board.run({ runId: "r1", name: "아침 정리", state: "done", calls: 3, start: "person" });
    t.at(60_000);
    expect(t.shown).toHaveLength(2);
  });
});

describe("a protocol's run (#1322, ADR 0622)", () => {
  it('is answered by "어디까지 했어?" with its count, even inside a step\'s own turn, and says no lines of its own', () => {
    const t = setup({ running: false });
    t.board.protocol({ id: "p1", phrase: "작업 모드", total: 3, done: 0, step: "터미널 열기" });
    t.at(4000);
    t.board.protocol({ id: "p1", phrase: "작업 모드", total: 3, done: 1, step: "메일 정리" });
    t.at(25_000);
    // The step's own turn does not hide the run it belongs to.
    t.board.begin(false);
    t.at(30_000);
    expect(t.board.asked("어디까지 했어?")).toEqual({
      line: "3개 중 1개 했어요, 33%예요. 메일 정리 중이에요. 30초째예요.",
      shown: false,
    });
    // The run says each step itself as it starts, so the board adds none.
    expect(t.shown).toEqual([]);
    t.board.end();
    t.board.protocol({ id: "p1", phrase: "작업 모드", total: 3, done: 3, ended: true });
    t.at(40_000);
    expect(t.board.asked("어디까지 했어?")).toEqual({ line: "방금 끝났어요.", shown: false });
  });
});
