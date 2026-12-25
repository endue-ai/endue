/**
 * Acceptance tests of #1561: a listen of hers in which no voice was heard sends nothing to endue AI
 * (ADR 0780). Her spoken turn runs over the bridge's microphone with the cloud voice on, as on a
 * signed-in Mac: kept listening through silence, a follow-up window that passes in silence, a click
 * with nothing said, a turn stopped while it listens and a room sound with no words never ask
 * endue AI's dictation; a voice the device wrote no words for still does, once.
 */
import { describe, expect, test, vi } from "vitest";
import type { CaptureFrame, CaptureOptions, MicCapture, ShellBridge } from "../bridge/types";
import type { CloudEar } from "./cloud-ear";
import { cloudLangs } from "./cloud-langs";
import type { CloudVoiceHost } from "./cloud-voice";
import { openMic } from "./ear";
import { type HandsFreeHeard, Talk, type TalkDeps } from "./talk";
import type { Kept } from "./talk-types";

const flush = () => new Promise((r) => setTimeout(r, 0));
const STEP = 20;

/** What the room sounds like at a time (ms): a near voice or not, and the device's words so far. */
type Room = (now: number) => { loud: boolean; words: string };

const QUIET = new Int16Array(320);
/** 20 ms of broadband sound at 16 kHz, loud enough to be a near voice in every band. */
const VOICE = (() => {
  let seed = 7;
  return Int16Array.from({ length: 320 }, () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.round((seed / 2147483648 - 0.5) * 24000);
  });
})();

/** The bridge's microphone in `room`: each open capture gets a frame per step and any words. */
function microphone(room: Room) {
  type Open = { onFrame: (f: CaptureFrame) => void; o?: CaptureOptions; words: string };
  const open = new Set<Open>();
  const audio: ShellBridge["audio"] = {
    levels: () => ({ user: [], eris: [] }),
    capture: async (
      onFrame: (f: CaptureFrame) => void,
      _ended?: () => void,
      o?: CaptureOptions,
    ) => {
      const capture: Open = { onFrame, o, words: "" };
      open.add(capture);
      return {
        captureId: "c",
        stop: async () => {
          open.delete(capture);
          o?.onHeard?.(capture.words, true);
        },
      } satisfies MicCapture;
    },
  };
  const tick = (now: number) => {
    const { loud, words } = room(now);
    for (const c of open) {
      const samples = loud ? VOICE : QUIET;
      c.onFrame({ samples, sampleRate: 16000, rmsDb: loud ? -12 : -90, peakDb: 0, atMs: now });
      // A capture's words stand once heard, as the recogniser's do.
      if (words && words !== c.words) {
        c.words = words;
        c.o?.onHeard?.(words, false);
      }
    }
  };
  return { audio, tick };
}

/** Her turn on a signed-in desk: endue AI's ear counts what it is asked to write down. */
function desk(room: Room, options: { kept?: boolean; followUp?: number; free?: string } = {}) {
  const mic = microphone(room);
  const dictated: number[] = [];
  const host: CloudVoiceHost = {
    ready: async () => true,
    dictate: vi.fn(async (_wav: string, ms: number) => {
      dictated.push(ms);
      return { ok: true as const, text: "" };
    }),
    speech: async () => ({ ok: false, reason: "failed" }),
  };
  const cloud: CloudEar = { host, on: () => true, langs: cloudLangs() };
  let kept = options.kept === true;
  const keep: Kept = {
    on: () => kept,
    end: () => {
      kept = false;
    },
    ends: () => false,
  };
  const asked: string[] = [];
  const free = options.free;
  const deps: TalkDeps = {
    lang: () => "ko",
    openEar: async () => (await openMic("ko", undefined, mic.audio, cloud)) ?? "none",
    answer: async (text) => {
      asked.push(text);
      return { text: "네." };
    },
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: () => 0,
    voice: () => null,
    setState: () => {},
    hush: () => {},
    kept: keep,
    ...(options.followUp ? { followUp: () => options.followUp ?? 0 } : {}),
    ...(free
      ? {
          handsFree: () => ({
            hear: async (text: string, final: boolean): Promise<HandsFreeHeard> =>
              final && text === free
                ? { heard: "shown", line: text, mark: "done" }
                : { heard: "eris", text },
          }),
          listensAgain: () => false,
        }
      : {}),
  };
  const talk = new Talk(deps);
  let now = 0;
  return {
    talk,
    dictated,
    asked,
    now: () => now,
    async run(until: number) {
      for (; now <= until; now += STEP) {
        mic.tick(now);
        talk.update(now);
        await flush();
      }
    },
  };
}

const silence: Room = () => ({ loud: false, words: "" });

describe("a listen with no voice sends nothing to endue AI (#1561)", () => {
  test("kept listening through a minute of silence", async () => {
    const d = desk(silence, { kept: true });
    d.talk.toggle(0);
    await d.run(60_000);
    expect(d.dictated).toEqual([]);
    expect(d.talk.phase).toBe("listening");
  }, 30_000);

  test("a follow-up window that passes in silence", async () => {
    // "볼륨 올려" from 0.5 s to 1.5 s runs hands-free; then nothing is said.
    const room: Room = (t) => ({
      loud: t >= 500 && t < 1500,
      words: t >= 700 && t < 1500 ? "볼륨 올려" : "",
    });
    const d = desk(room, { followUp: 8, free: "볼륨 올려" });
    d.talk.toggle(0);
    await d.run(15_000);
    expect(d.talk.phase).toBe("off");
    expect(d.dictated).toEqual([]);
  }, 30_000);

  test("a click with nothing said", async () => {
    const d = desk(silence);
    d.talk.toggle(0);
    await d.run(10_000);
    expect(d.dictated).toEqual([]);
    expect(d.asked).toEqual([]);
  });

  test("a turn stopped while it listens", async () => {
    const d = desk(silence);
    d.talk.toggle(0);
    await d.run(3_000);
    expect(d.talk.phase).toBe("listening");
    d.talk.cancel();
    await d.run(6_000);
    expect(d.dictated).toEqual([]);
  });

  test("a room sound that brought no word for eight seconds is not a voice", async () => {
    const d = desk(() => ({ loud: true, words: "" }));
    d.talk.toggle(0);
    await d.run(12_000);
    expect(d.dictated).toEqual([]);
  });

  test("a voice the device wrote no words for still goes to endue AI once", async () => {
    const d = desk((t) => ({ loud: t >= 300 && t < 1300, words: "" }));
    d.talk.toggle(0);
    await d.run(6_000);
    expect(d.dictated).toHaveLength(1);
  });
});
