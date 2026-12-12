/**
 * Acceptance tests of #1271 (ADR 0611): when the brain is late, a line it answers gets her short ack
 * within 600 ms of the person's last word; an answer in time, a command, or silence gets none. The
 * times to her first sound are reported once her answer sounds.
 */
import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import {
  type Ear,
  type HandsFreeHeard,
  NOTHING_LINES,
  type Reply,
  type Speech,
  Talk,
} from "./talk";
import type { Measured, SpeechQueue } from "./talk-types";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

/** The person says `words` from 0 to 600 ms (or nothing). */
function asking(words: string, loud = 600): Ear {
  return {
    live: true,
    words: true,
    bands: (at) => (at < loud ? LOUD : SILENT),
    interim: () => words,
    close: async () => words,
  };
}

/** A clip that sounds when handed and plays for 700 ms. */
function clip(clock: () => number): Speech {
  let end: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    end = resolve;
  });
  const from = clock();
  const timer = setInterval(() => {
    if (clock() >= from + 700) end();
  }, 0);
  void done.finally(() => clearInterval(timer));
  return {
    done,
    stop: () => end(),
    onBegin: (begin) => begin(0, "", true),
  };
}

/** A desk whose brain answers after `late` ms, with her ack and streaming voice. */
function desk(o: { words: string; late: number; loud?: number; heard?: HandsFreeHeard }) {
  let now = 0;
  const acks: number[] = [];
  const begun: number[] = [];
  const measured: Measured[] = [];
  const lines: string[] = [];
  const queue = (): SpeechQueue => {
    let end: () => void = () => {};
    const done = new Promise<void>((resolve) => {
      end = resolve;
    });
    const begins: ((index: number, text: string, exact: boolean) => void)[] = [];
    let index = 0;
    return {
      done,
      push: (text) => {
        begun.push(now);
        for (const begin of begins) begin(index++, text, true);
      },
      end: () => end(),
      stop: () => end(),
      onBegin: (begin) => begins.push(begin),
    };
  };
  const talk = new Talk({
    lang: () => "ko",
    openEar: async () => asking(o.words, o.loud),
    answer: async () => {
      const from = now;
      while (now < from + o.late) await flush();
      return { text: "오늘은 회의가 두 개 있어요." } satisfies Reply;
    },
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: (text) => {
      lines.push(text);
      return now;
    },
    voice: () => null,
    voiceQueue: queue,
    ack: () => {
      acks.push(now);
      return clip(() => now);
    },
    measured: (run) => measured.push(run),
    handsFree: o.heard ? () => ({ hear: async () => o.heard as HandsFreeHeard }) : undefined,
    setState: () => {},
    hush: () => {},
  });
  const run = async (until: number, step = 20) => {
    for (; now <= until; now += step) {
      talk.update(now);
      await flush();
    }
  };
  return { talk, run, acks, begun, measured, lines };
}

describe("her ack while the brain thinks", () => {
  test("a line for the brain gets an ack within 600 ms when the answer is late", async () => {
    const t = desk({ words: "오늘 일정 알려줘", late: 2000 });
    t.talk.toggle(0);
    await t.run(4000);
    // The person's last word was heard at 580 ms; the line reads complete.
    const last = 580;
    expect(t.acks).toHaveLength(1);
    expect((t.acks[0] ?? Infinity) - last).toBeLessThanOrEqual(600);
    expect(t.lines).toEqual(["오늘은 회의가 두 개 있어요."]);
    // Her answer waited for the ack to end, then sounded; both times were reported, once.
    expect(t.begun[0]).toBeGreaterThanOrEqual((t.acks[0] ?? 0) + 700);
    expect(t.measured).toHaveLength(1);
    expect(t.measured[0]?.ack).toBeLessThanOrEqual(600);
    // Timed at the frame after it began: never early, at most a frame late.
    const answer = (t.begun[0] ?? 0) - last;
    expect(t.measured[0]?.answer).toBeGreaterThanOrEqual(answer);
    expect(t.measured[0]?.answer).toBeLessThanOrEqual(answer + 20);
    expect(t.measured[0]?.approximate).toBe(false);
  });

  test("no ack when the answer is ready in time, for a command, or for silence", async () => {
    const quick = desk({ words: "오늘 일정 알려줘", late: 40 });
    quick.talk.toggle(0);
    await quick.run(3000);
    expect(quick.acks).toEqual([]);
    expect(quick.lines).toEqual(["오늘은 회의가 두 개 있어요."]);
    expect(quick.measured[0]?.ack).toBeUndefined();

    const command = desk({
      words: "화면 찍어줘",
      late: 2000,
      heard: { heard: "shown", line: "찍었어요", mark: "done" },
    });
    command.talk.toggle(0);
    await command.run(3000);
    expect(command.acks).toEqual([]);

    const silence = desk({ words: "", late: 2000, loud: 0 });
    silence.talk.toggle(0);
    await silence.run(10_000, 50);
    expect(silence.acks).toEqual([]);
    expect(silence.lines).toEqual([NOTHING_LINES.ko]);
  });
});
