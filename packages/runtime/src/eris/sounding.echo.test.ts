/**
 * Tests of ADR 0877: her turn ear takes her voice out where the desk plays it, so it hears the
 * person again `ECHO_TAIL_MS` after her line instead of `VOICE_TAIL_MS`, and leaves out the end of
 * her line where the recogniser heard what the canceller left of it. A plain ear, and an ear with no
 * count of her lines, keep the long tail.
 */
import { describe, expect, test, vi } from "vitest";
import type { Bands } from "../bridge/types";
import {
  ECHO_TAIL_MS,
  pastHer,
  pastHerEnd,
  STUCK_MS,
  soundingOut,
  VOICE_TAIL_MS,
} from "./sounding";
import type { Ear, HerVoice } from "./talk-types";
import type { VoiceOutHost, VoicePlayed } from "./voice-out";

const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

function desk() {
  const listeners: ((played: VoicePlayed) => void)[] = [];
  const host: VoiceOutHost = {
    play: vi.fn(async () => {}),
    hush: vi.fn(async () => {}),
    onPlayed: (listener) => {
      listeners.push(listener);
      return () => {};
    },
  };
  const clock = { now: 0 };
  const counted = soundingOut(host, () => clock.now);
  const ended = (line: string) => {
    for (const listener of listeners) listener({ line, reason: "done" });
  };
  const piece = (line: string, ms: number, text?: string, last = true) =>
    counted.out.play(line, new Int16Array((24_000 * ms) / 1000), 24_000, last, text);
  return { clock, counted, ended, piece };
}

describe("her lines as an echo-cancelled ear reads them", () => {
  test("a line plays until it ended and a short tail after, inside the long one", async () => {
    const d = desk();
    expect(d.counted.playing()).toBe(false);
    await d.piece("eris-1", 1000, "네, 볼게요.");
    d.clock.now = 900;
    expect(d.counted.playing()).toBe(true);
    d.clock.now = 1000;
    d.ended("eris-1");
    d.clock.now = 1000 + ECHO_TAIL_MS - 1;
    expect(d.counted.playing()).toBe(true);
    d.clock.now = 1000 + ECHO_TAIL_MS;
    expect(d.counted.playing()).toBe(false);
    expect(d.counted.sounding()).toBe(true);
    d.clock.now = 1000 + VOICE_TAIL_MS;
    expect(d.counted.sounding()).toBe(false);
    expect(ECHO_TAIL_MS).toBeLessThan(VOICE_TAIL_MS);
  });

  test("a line the core never ends stops playing past STUCK_MS, as it stops sounding", async () => {
    const d = desk();
    await d.piece("eris-1", 1000, "네.");
    d.clock.now = 1000 + STUCK_MS + ECHO_TAIL_MS;
    expect(d.counted.playing()).toBe(false);
  });

  test("what her latest line says: its first piece's text, kept after it ended", async () => {
    const d = desk();
    expect(d.counted.said()).toBe("");
    await d.piece("eris-1", 500, "  내일 일정은 세 개예요.  ", false);
    await d.piece("eris-1", 500, "a later piece's text does not replace it");
    expect(d.counted.said()).toBe("내일 일정은 세 개예요.");
    d.ended("eris-1");
    expect(d.counted.said()).toBe("내일 일정은 세 개예요.");
    // A line with no text keeps the last one said.
    await d.piece("eris-2", 500);
    expect(d.counted.said()).toBe("내일 일정은 세 개예요.");
    await d.piece("eris-3", 500, "Done.");
    expect(d.counted.said()).toBe("Done.");
  });
});

describe("the end of her line, heard late", () => {
  test.each([
    // Two words of her line's end, however punctuated or cased.
    ["알려 드릴게요 내일 일정 바꿔", "일정을 알려 드릴게요.", "내일 일정 바꿔"],
    ["for you. Open my mail", "I can do that for you.", "Open my mail"],
    // One word of three letters or more.
    ["있어요 메일 확인해줘", "오늘은 회의가 세 개 있어요.", "메일 확인해줘"],
    ["calendar what about Friday", "That is on your calendar.", "what about Friday"],
    // One short word may be the person's own: kept.
    ["it is fine", "Shall I open it?", "it is fine"],
    ["네 좋아", "할까요? 네", "네 좋아"],
    // Not the end of her line: kept, even when the words are hers.
    ["내일 일정 바꿔", "내일 일정은 세 개예요.", "내일 일정 바꿔"],
    ["I can open it", "I can do that for you.", "I can open it"],
    // All of it was hers.
    ["드릴게요", "알려 드릴게요.", ""],
    // Nothing to compare.
    ["  오늘 날씨  ", "", "오늘 날씨"],
    ["", "알려 드릴게요.", ""],
  ])("%j after %j is %j", (text, said, left) => {
    expect(pastHerEnd(text, said)).toBe(left);
  });

  test("a line without spaces goes by characters, three or more", () => {
    expect(pastHerEnd("ますか明日の予定は", "予定を確認しますか")).toBe("明日の予定は");
    expect(pastHerEnd("吗明天呢", "要我帮你查一下吗")).toBe("吗明天呢");
    expect(pastHerEnd("一下吗明天呢", "要我帮你查一下吗")).toBe("明天呢");
    expect(pastHerEnd("明天的天气", "要我帮你查一下吗")).toBe("明天的天气");
  });
});

describe("her echo-cancelled turn ear past her voice", () => {
  function capture(echoed: boolean) {
    const state = { words: "" };
    const ear: Ear = {
      live: true,
      words: true,
      bands: () => LOUD,
      interim: () => state.words,
      close: vi.fn(async () => state.words),
      ...(echoed ? { echoed: true } : {}),
    };
    return { state, ear };
  }

  function her(text: string) {
    const state = { playing: true, sounding: true };
    const voice: HerVoice = { playing: () => state.playing, said: () => text };
    return { state, voice, sounding: () => state.sounding };
  }

  test("hears the person once her line stopped playing, while a plain ear still waits", async () => {
    const h = her("내일 일정을 알려 드릴게요.");
    const echo = capture(true);
    const plain = capture(false);
    const ears = [pastHer(echo.ear, h.sounding, h.voice), pastHer(plain.ear, h.sounding, h.voice)];
    for (const c of [echo, plain]) c.state.words = "알려 드릴";
    expect(ears.map((e) => e.interim())).toEqual(["", ""]);
    // Her line ended: past the short tail, inside the long one.
    h.state.playing = false;
    for (const c of [echo, plain]) c.state.words = "알려 드릴 드릴게요 응 그거 열어";
    expect(ears[0]?.bands(0)).toEqual(LOUD);
    expect(ears[1]?.bands(0)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(ears[0]?.interim()).toBe("응 그거 열어");
    expect(ears[1]?.interim()).toBe("");
    expect(await ears[0]?.close()).toBe("응 그거 열어");
    expect(ears[0]?.echoed).toBe(true);
    expect(ears[1]?.echoed).toBeUndefined();
  });

  test("an echoed ear with no count of her lines keeps the long tail", () => {
    const echo = capture(true);
    let sounding = true;
    const ear = pastHer(echo.ear, () => sounding);
    echo.state.words = "드릴게요";
    expect(ear.interim()).toBe("");
    sounding = false;
    echo.state.words = "드릴게요 열어";
    expect(ear.interim()).toBe("열어");
  });

  test("a listen her voice never sounded in keeps every word, her end aside", async () => {
    const h = her("알려 드릴게요.");
    h.state.playing = false;
    const echo = capture(true);
    const ear = pastHer(echo.ear, h.sounding, h.voice);
    echo.state.words = "오늘 일정 알려줘";
    expect(ear.interim()).toBe("오늘 일정 알려줘");
    expect(await ear.close()).toBe("오늘 일정 알려줘");
  });
});
