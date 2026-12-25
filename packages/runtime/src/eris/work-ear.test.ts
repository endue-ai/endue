/**
 * Acceptance tests of #1309 (JV-02c, ADR 0612): while a turn of hers runs, a plain on-device ear
 * listens for the cut-in words; one at the start of a sentence, over a near voice, stops the work in
 * the frame it is heard. Her own voice and far voices do not.
 */
import { describe, expect, test, vi } from "vitest";
import type { Bands } from "../bridge/types";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import type { Ear } from "./talk-types";
import {
  ASIDE_HOLD_MS,
  cutWork,
  NEAR_MS,
  SENTENCE_PAUSE_MS,
  VOICE_TAIL_MS,
  type Work,
  WorkEar,
  workOf,
} from "./work-ear";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

/** A capture whose words and loudness the test sets. */
function mic() {
  const state = { words: "", loud: false };
  const close = vi.fn(async () => state.words);
  const ear: Ear = {
    live: true,
    words: true,
    bands: () => (state.loud ? LOUD : SILENT),
    interim: () => state.words,
    close,
  };
  const open = vi.fn(async () => ear);
  return { state, open, close };
}

async function rig(work: Work = "working", asides = false) {
  const m = mic();
  const ear = new WorkEar(
    m.open,
    () => "ko",
    () => asides,
  );
  ear.update(0, work);
  await flush();
  return { ...m, ear };
}

describe("the ear while she works", () => {
  test("listens only while she works", async () => {
    const m = mic();
    const ear = new WorkEar(m.open, () => "ko");
    expect(ear.update(0, "off")).toBeNull();
    expect(m.open).not.toHaveBeenCalled();
    ear.update(10, "working");
    await flush();
    ear.update(20, "working");
    ear.update(30, "voiced");
    expect(m.open).toHaveBeenCalledTimes(1);
    ear.update(40, "off");
    expect(m.close).toHaveBeenCalledTimes(1);
  });

  test("a cut-in stops her work in the frame it is heard", async () => {
    const r = await rig();
    r.state.loud = true;
    expect(r.ear.update(100, "working")).toBeNull();
    r.state.words = "잠깐만, 메일 먼저";
    const cut = r.ear.update(120, "working");
    expect(cut?.heard).toBe("잠깐만");
    expect(cut?.ear.interim()).toBe("메일 먼저");
    // The ear went with the cut: none opens again until this work is over.
    expect(r.ear.update(140, "working")).toBeNull();
    await flush();
    expect(r.open).toHaveBeenCalledTimes(1);
    r.ear.update(160, "off");
    r.ear.update(180, "working");
    expect(r.open).toHaveBeenCalledTimes(2);
  });

  test("her own voice and far voices do not cut", async () => {
    const r = await rig();
    // Her ack says it, and its words come in a little after it ends.
    r.state.loud = true;
    r.state.words = "아니 잠깐 볼게요";
    expect(r.ear.update(100, "voiced")).toBeNull();
    expect(r.ear.update(100 + VOICE_TAIL_MS - 50, "working")).toBeNull();
    // The person's sentence: its fifth word is a cut-in, too late to count.
    let at = 100 + VOICE_TAIL_MS + SENTENCE_PAUSE_MS;
    expect(r.ear.update(at, "working")).toBeNull();
    r.state.words += " 오늘 회의는 몇 시 그만";
    at += 50;
    expect(r.ear.update(at, "working")).toBeNull();
    // A new sentence, then quiet: its cut-in comes in with no near voice.
    at += SENTENCE_PAUSE_MS + 50;
    expect(r.ear.update(at, "working")).toBeNull();
    r.state.loud = false;
    at += NEAR_MS + 50;
    r.state.words += " 잠깐";
    expect(r.ear.update(at, "working")).toBeNull();
    // A near sentence after a pause that starts with it cuts.
    r.state.loud = true;
    at += 50;
    expect(r.ear.update(at, "working")).toBeNull();
    r.state.words += " 잠깐 멈춰";
    const cut = r.ear.update(at + 50, "working");
    expect(cut?.heard).toBe("아니 잠깐 볼게요 오늘 회의는 몇 시 그만 잠깐 잠깐");
  });
});

describe("a stop said alone while she works (ADR 0886)", () => {
  test("그만 goes to her spoken turn whole, which stops everything", async () => {
    const r = await rig();
    r.state.loud = true;
    expect(r.ear.update(100, "working")).toBeNull();
    r.state.words = "그만";
    const cut = r.ear.update(120, "working");
    expect(cut?.aside).toBe(true);
    expect(cut?.heard).toBe("");
    expect(cut?.ear.interim()).toBe("그만");
  });

  test("취소 that stood alone goes too, with Listening off; a longer sentence does not", async () => {
    const r = await rig();
    r.state.loud = true;
    expect(r.ear.update(80, "working")).toBeNull();
    r.state.words = "취소";
    expect(r.ear.update(100, "working")).toBeNull();
    const cut = r.ear.update(100 + ASIDE_HOLD_MS, "working");
    expect(cut?.aside).toBe(true);
    expect(cut?.ear.interim()).toBe("취소");
    const other = await rig();
    other.state.loud = true;
    other.ear.update(80, "working");
    other.state.words = "취소 버튼 눌러 줘";
    other.ear.update(100, "working");
    expect(other.ear.update(100 + ASIDE_HOLD_MS, "working")).toBeNull();
  });

  test("so does a line that says to keep off the mouse, but not while it goes on (ADR 1015)", async () => {
    const r = await rig();
    r.state.loud = true;
    expect(r.ear.update(80, "working")).toBeNull();
    r.state.words = "내 마우스";
    r.ear.update(100, "working");
    expect(r.ear.update(100 + ASIDE_HOLD_MS, "working")).toBeNull();
    r.state.words = "내 마우스 가져가지 마";
    expect(r.ear.update(120 + ASIDE_HOLD_MS, "working")).toBeNull();
    const cut = r.ear.update(120 + 2 * ASIDE_HOLD_MS, "working");
    expect([cut?.aside, cut?.ear.interim()]).toEqual([true, "내 마우스 가져가지 마"]);
    const more = await rig();
    more.state.loud = true;
    more.ear.update(80, "working");
    more.state.words = "마우스 쓰지 말고 저장해 줘";
    more.ear.update(100, "working");
    expect(more.ear.update(100 + ASIDE_HOLD_MS, "working")).toBeNull();
  });
});

describe("a line to her while she works (ADR 0770)", () => {
  test("a near sentence with no cut-in is an aside, from where it began", async () => {
    const r = await rig("working", true);
    r.state.loud = true;
    expect(r.ear.update(100, "working")).toBeNull();
    r.state.words = "음";
    expect(r.ear.update(150, "working")).toBeNull();
    // A pause, then a new sentence: its first three words hold no cut-in.
    r.state.loud = false;
    expect(r.ear.update(200, "working")).toBeNull();
    r.state.loud = true;
    const at = 150 + SENTENCE_PAUSE_MS + 100;
    expect(r.ear.update(at, "working")).toBeNull();
    r.state.words += " 메일 정리도 해 줘";
    const aside = r.ear.update(at + 50, "working");
    expect(aside?.aside).toBe(true);
    expect(aside?.heard).toBe("음");
    expect(aside?.ear.interim()).toBe("메일 정리도 해 줘");
    // The ear went with it: none opens again until this work is over.
    expect(r.ear.update(at + 100, "working")).toBeNull();
  });

  test("three words make an aside; two wait a moment; a cut-in still cuts", async () => {
    const r = await rig("working", true);
    r.state.loud = true;
    r.ear.update(50, "working");
    r.state.words = "오늘 회의 몇 시야";
    const aside = r.ear.update(100, "working");
    expect(aside?.aside).toBe(true);
    expect(aside?.heard).toBe("");
    expect(aside?.ear.interim()).toBe("오늘 회의 몇 시야");
    // Two words: an aside once they stood a moment.
    const two = await rig("working", true);
    two.state.loud = true;
    two.ear.update(50, "working");
    two.state.words = "1번 어디까지?";
    expect(two.ear.update(100, "working")).toBeNull();
    expect(two.ear.update(100 + ASIDE_HOLD_MS + 10, "working")?.aside).toBe(true);
    // A cut-in among the first words cuts, as before.
    const cut = await rig("working", true);
    cut.state.loud = true;
    cut.ear.update(50, "working");
    cut.state.words = "잠깐 멈춰";
    const stopped = cut.ear.update(100, "working");
    expect(stopped?.aside).toBeUndefined();
    expect(stopped?.heard).toBe("잠깐");
  });

  test("without Listening, or over her own voice, there is no aside", async () => {
    const r = await rig("working", false);
    r.state.loud = true;
    r.ear.update(50, "working");
    r.state.words = "오늘 회의 몇 시야";
    expect(r.ear.update(100, "working")).toBeNull();
    const voiced = await rig("working", true);
    voiced.state.loud = true;
    voiced.ear.update(50, "working");
    voiced.state.words = "오늘 회의 몇 시야";
    expect(voiced.ear.update(100, "voiced")).toBeNull();
    expect(voiced.ear.update(100 + VOICE_TAIL_MS - 50, "working")).toBeNull();
  });

  test("an aside stops nothing, and she shows that the work goes on", () => {
    const store = {
      get: () => ({
        lang: "ko",
        erisTasks: [
          { n: 1, state: "running" },
          { n: 2, state: "done" },
        ],
      }),
    } as unknown as ShellCtx["store"];
    const her = { phase: "thinking", voiced: false, cutIn: vi.fn() } as never as Parameters<
      typeof cutWork
    >[1];
    const stop = vi.fn();
    const ear = {} as Ear;
    const show = vi.fn();
    cutWork(
      { store },
      her,
      { stop, card: { at: () => "Safari" } } as never,
      {
        ear,
        heard: "",
        aside: true,
      },
      show,
    );
    expect(stop).not.toHaveBeenCalled();
    expect(her.cutIn).toHaveBeenCalledWith(ear, "", true);
    expect(show).toHaveBeenCalledWith("듣는 중 · 1번 작업은 계속");
  });
});

describe("when she works", () => {
  const ctx = (listening: boolean, listen = true, mic = "wake-word") =>
    ({
      store: {
        get: () => ({
          listening,
          modeId: "m",
          modes: [{ manifest: { id: "m" }, eris: { scope: { mic } } }],
        }),
      },
      attention: { now: () => ({ listen }) },
    }) as unknown as Pick<ShellCtx, "store" | "attention">;
  const turns = (running: boolean) => ({ card: { running: () => running } }) as never;
  const talk = (phase: string, voiced = false) =>
    ({ phase, voiced, cutIn: vi.fn() }) as unknown as Parameters<typeof workOf>[1];

  test("her spoken turn thinking, or a typed turn while she may listen", () => {
    expect(workOf(ctx(false), talk("thinking"), turns(false))).toBe("working");
    expect(workOf(ctx(false), talk("thinking", true), turns(false))).toBe("voiced");
    expect(workOf(ctx(false), talk("speaking"), turns(true))).toBe("off");
    expect(workOf(ctx(false), talk("listening"), turns(true))).toBe("off");
    expect(workOf(ctx(true), talk("off"), turns(true))).toBe("working");
    expect(workOf(ctx(true), talk("off"), turns(false))).toBe("off");
    // Listening off, the person away or the mode's microphone off: a typed turn opens no ear.
    expect(workOf(ctx(false), talk("off"), turns(true))).toBe("off");
    expect(workOf(ctx(true, false), talk("off"), turns(true))).toBe("off");
    expect(workOf(ctx(true, true, "off"), talk("off"), turns(true))).toBe("off");
  });

  test("any line of hers that sounds through the desk is her voice, said in the turn or not", () => {
    // What she can do here, a brief or a reminder, said as a typed turn or her spoken one works.
    const sounding = () => true;
    expect(workOf(ctx(true), talk("off"), turns(true), sounding)).toBe("voiced");
    expect(workOf(ctx(false), talk("thinking"), turns(false), sounding)).toBe("voiced");
    expect(workOf(ctx(true), talk("off"), turns(true), () => false)).toBe("working");
    // With no work of hers, her voice opens no ear.
    expect(workOf(ctx(true), talk("off"), turns(false), sounding)).toBe("off");
    expect(workOf(ctx(true), talk("speaking"), turns(true), sounding)).toBe("off");
  });

  test("her line said outside the turn, heard on the ear, is no line to her", async () => {
    // ADR 0853: "이 컴퓨터에서 제가 할 수 있는 일이에요…" said aloud while she works.
    const r = await rig("working", true);
    r.state.loud = true;
    r.state.words = "이 컴퓨터 에서 제가 할 수 있는 일이에요";
    expect(r.ear.update(100, "voiced")).toBeNull();
    r.state.words = "이 컴퓨터 에서 제가 할 수 있는 일이에요 지금 할 수 있는 일 듣고 말하기";
    expect(r.ear.update(1500, "voiced")).toBeNull();
    // Her line ends; its last words come in after it.
    r.state.loud = false;
    r.state.words += " 화면 보기";
    expect(r.ear.update(1500 + VOICE_TAIL_MS - 50, "working")).toBeNull();
    expect(r.ear.update(1500 + VOICE_TAIL_MS + 2000, "working")).toBeNull();
    // The person speaks after her: their line is heard from where it began.
    r.state.loud = true;
    const at = 1500 + VOICE_TAIL_MS + 2000 + SENTENCE_PAUSE_MS;
    expect(r.ear.update(at, "working")).toBeNull();
    r.state.words += " 메일 열어 줘";
    const aside = r.ear.update(at + 50, "working");
    expect(aside?.aside).toBe(true);
    expect(aside?.ear.interim()).toBe("메일 열어 줘");
  });

  test("a cut stops the turn and her spoken turn takes the ear", () => {
    const store = { get: () => ({ lang: "ko" }) } as unknown as ShellCtx["store"];
    const her = talk("thinking");
    const stop = vi.fn(() => true);
    const ear = {} as Ear;
    cutWork({ store }, her, { stop, card: { at: () => "Safari" } } as never, {
      ear,
      heard: "잠깐",
    });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(her.cutIn).toHaveBeenCalledWith(ear, erisText("ko", "cut.stopped", { what: "Safari" }));
    cutWork({ store }, her, { stop, card: { at: () => undefined } } as never, {
      ear,
      heard: "잠깐",
    });
    expect(her.cutIn).toHaveBeenLastCalledWith(ear, erisText("ko", "cut.stoppedPlain"));
  });
});

test.each(["1번 멈춰", "2-1 멈춰", "아니 1번 멈춰"])("keeps the target in %s", async (words) => {
  const r = await rig("working", true);
  r.state.loud = true;
  r.ear.update(100, "working");
  r.state.words = words;
  const cut = r.ear.update(120, "working");
  expect(cut?.aside).toBe(true);
  expect(cut?.ear.interim()).toBe(words);
});
