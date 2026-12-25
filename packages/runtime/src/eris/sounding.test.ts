/**
 * Tests of ADR 0853: every line of hers through the desk counts as sounding from its first piece
 * until the core says how it ended, and a moment after; her ear for a spoken turn leaves out what
 * it heard meanwhile, so her own voice never becomes the person's line.
 */
import { describe, expect, test, vi } from "vitest";
import type { Bands } from "../bridge/types";
import { pastHer, STUCK_MS, soundingOut, VOICE_TAIL_MS } from "./sounding";
import type { Ear } from "./talk-types";
import type { VoiceOutHost, VoicePlayed } from "./voice-out";

const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

/** The desk's output, whose ends the test says, on a clock the test moves. */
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
  const ended = (line: string, reason: VoicePlayed["reason"] = "done") => {
    for (const listener of listeners) listener({ line, reason });
  };
  /** A piece of `line`, `ms` long, at 24 kHz. */
  const piece = (line: string, ms: number, last = true) =>
    counted.out.play(line, new Int16Array((24_000 * ms) / 1000), 24_000, last, "네, 볼게요.");
  return { host, clock, counted, ended, piece };
}

describe("her lines as they sound", () => {
  test("a line sounds from its first piece until the core says it ended, and a moment after", async () => {
    const d = desk();
    expect(d.counted.sounding()).toBe(false);
    await d.piece("eris-1", 2000);
    expect(d.host.play).toHaveBeenCalledTimes(1);
    d.clock.now = 1500;
    expect(d.counted.sounding()).toBe(true);
    d.clock.now = 2100;
    d.ended("eris-1");
    expect(d.counted.sounding()).toBe(true);
    d.clock.now = 2100 + VOICE_TAIL_MS - 1;
    expect(d.counted.sounding()).toBe(true);
    d.clock.now = 2100 + VOICE_TAIL_MS;
    expect(d.counted.sounding()).toBe(false);
  });

  test("a hushed or cut line ends as a done one, and its late pieces do not count again", async () => {
    for (const reason of ["hushed", "cut"] as const) {
      const d = desk();
      await d.piece("eris-1", 3000, false);
      d.clock.now = 400;
      d.ended("eris-1", reason);
      // A piece the voice had sent before it heard of the end.
      await d.piece("eris-1", 3000);
      d.clock.now = 400 + VOICE_TAIL_MS;
      expect(d.counted.sounding(), reason).toBe(false);
    }
  });

  test("one line follows another: the voice counts until the last one ended", async () => {
    const d = desk();
    await d.piece("eris-1", 1000);
    d.clock.now = 1000;
    d.ended("eris-1");
    d.clock.now = 1200;
    await d.piece("eris-2", 1000);
    d.clock.now = 1000 + VOICE_TAIL_MS + 100;
    expect(d.counted.sounding()).toBe(true);
    d.clock.now = 2200;
    d.ended("eris-2");
    d.clock.now = 2200 + VOICE_TAIL_MS;
    expect(d.counted.sounding()).toBe(false);
  });

  test("a line the core never says ended stops counting a while past its length", async () => {
    const d = desk();
    await d.piece("eris-1", 1000, false);
    await d.piece("eris-1", 1000);
    d.clock.now = 2000 + STUCK_MS - 1;
    expect(d.counted.sounding()).toBe(true);
    d.clock.now = 2000 + STUCK_MS + VOICE_TAIL_MS;
    expect(d.counted.sounding()).toBe(false);
  });

  test("hush and how lines ended pass through to the desk", async () => {
    const d = desk();
    const heard = vi.fn();
    d.counted.out.onPlayed(heard);
    await d.piece("eris-1", 500);
    d.ended("eris-1");
    await d.counted.out.hush();
    expect(heard).toHaveBeenCalledWith({ line: "eris-1", reason: "done" });
    expect(d.host.hush).toHaveBeenCalledTimes(1);
  });
});

describe("her ear past her voice", () => {
  /** A capture whose words so far the test sets. */
  function capture() {
    const state = { words: "" };
    const ear: Ear = {
      live: true,
      words: true,
      bands: () => LOUD,
      interim: () => state.words,
      close: vi.fn(async () => state.words),
      voice: () => new Int16Array(4),
    };
    return { state, ear };
  }

  test("hears nothing while her line sounds, and only the person's words after it", async () => {
    const c = capture();
    let hers = true;
    const ear = pastHer(c.ear, () => hers);
    c.state.words = "이 컴퓨터에서 제가 할 수 있는 일이에요";
    expect(ear.interim()).toBe("");
    expect(ear.bands(0)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    c.state.words = "이 컴퓨터에서 제가 할 수 있는 일이에요 지금 할 수 있는 일";
    expect(ear.interim()).toBe("");
    hers = false;
    expect(ear.bands(0)).toEqual(LOUD);
    expect(ear.interim()).toBe("");
    c.state.words = "이 컴퓨터에서 제가 할 수 있는 일이에요 지금 할 수 있는 일 내일 일정 알려줘";
    expect(ear.interim()).toBe("내일 일정 알려줘");
    expect(await ear.close()).toBe("내일 일정 알려줘");
    // The line's audio stays there for the voice check (ADR 0613).
    expect(ear.voice?.()).toHaveLength(4);
  });

  test("how the line's final words compared with what stood comes through (ADR 0878)", () => {
    const c = capture();
    let final: "same" | "changed" | undefined;
    const ear = pastHer({ ...c.ear, final: () => final }, () => false);
    expect(ear.final?.()).toBeUndefined();
    final = "changed";
    expect(ear.final?.()).toBe("changed");
    // An ear that cannot tell gives no way to ask.
    expect(pastHer(c.ear, () => false).final).toBeUndefined();
  });

  test("a listen her voice never sounded in keeps every word", async () => {
    const c = capture();
    const ear = pastHer(c.ear, () => false);
    c.state.words = "오늘 일정 알려줘";
    expect(ear.interim()).toBe("오늘 일정 알려줘");
    expect(await ear.close(false)).toBe("오늘 일정 알려줘");
    expect(c.ear.close).toHaveBeenCalledWith(false);
  });

  test("her line still sounding as the listen closes leaves nothing of hers", async () => {
    const c = capture();
    const ear = pastHer(c.ear, () => true);
    c.state.words = "하고 있어요";
    expect(await ear.close()).toBe("");
  });
});
