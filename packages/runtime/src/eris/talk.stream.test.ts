/**
 * Acceptance tests of #1271 (ADR 0611): her answer is spoken sentence by sentence while the brain
 * still streams it, each sentence's soul text shown as her voice begins it, and a stop or a cut
 * ends the reply where it is.
 */
import { describe, expect, test, vi } from "vitest";
import type { Bands } from "../bridge/types";
import { type Ear, type Reply, type Speech, Talk } from "./talk";
import type { SpeechQueue } from "./talk-types";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];
const FULL = "Sure. You have a meeting at three. And lunch at one.";

/** The person says "what's on today" from 0 to 600 ms: a complete line. */
function asking(): Ear {
  return {
    live: true,
    words: true,
    bands: (at) => (at < 600 ? LOUD : SILENT),
    interim: () => "what's on today",
    close: async () => "what's on today",
  };
}

/** Her streaming voice: each pushed sentence begins at once; `cut` is the person cutting in. */
function voiceQueue(clock: () => number) {
  const pushed: { text: string; at: number }[] = [];
  const begins: ((index: number, text: string, exact: boolean) => void)[] = [];
  const cuts: ((heard: string) => void)[] = [];
  let end: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    end = resolve;
  });
  const stop = vi.fn(() => end());
  const queue: SpeechQueue = {
    done,
    waitForEnd: true,
    push(text) {
      pushed.push({ text, at: clock() });
      for (const begin of begins) begin(pushed.length - 1, text, true);
    },
    end: () => end(),
    stop,
    onBegin: (begin) => begins.push(begin),
    onCut: (cut) => cuts.push(cut),
  };
  const cut = (heard: string) => {
    for (const listener of cuts) listener(heard);
  };
  return { queue, pushed, stop, cut };
}

/** A desk whose brain streams `FULL` in three parts and ends 3 s after the line goes to it. */
function desk() {
  let now = 0;
  const due: { at: number; run: () => void }[] = [];
  const later = (ms: number, run: () => void) => due.push({ at: now + ms, run });
  const voice = voiceQueue(() => now);
  const lines: { text: string; at: number }[] = [];
  const states: string[] = [];
  let answered = -1;
  const hush = vi.fn();
  let cutEar: Ear | null = null;
  const talk = new Talk({
    lang: () => "en",
    openEar: async () => asking(),
    answer: (_line, soFar) =>
      new Promise<Reply>((resolve) => {
        later(200, () => soFar?.("Sure. You have"));
        later(900, () => soFar?.("Sure. You have a meeting at three. And"));
        later(3000, () => {
          answered = now;
          resolve({ text: FULL });
        });
      }),
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: (text) => {
      lines.push({ text, at: now });
      return now;
    },
    voice: (): Speech | null => null,
    voiceQueue: () => voice.queue,
    cutEar: async () => {
      cutEar = {
        live: true,
        words: true,
        bands: () => SILENT,
        interim: () => "",
        close: async () => "",
      };
      return cutEar;
    },
    setState: (s) => states.push(s),
    hush,
  });
  const run = async (until: number, step = 20) => {
    for (; now <= until; now += step) {
      for (const d of due.splice(0)) {
        if (d.at <= now) d.run();
        else due.push(d);
      }
      talk.update(now);
      await flush();
    }
  };
  return { talk, run, voice, lines, states, hush, answered: () => answered, now: () => now };
}

describe("her answer as the brain streams it", () => {
  test("her first sentence is spoken while the brain still streams", async () => {
    const t = desk();
    t.talk.toggle(0);
    await t.run(1500);
    // The line ended after "today" (580 ms) and its short pause; "Sure." finished in the stream.
    expect(t.voice.pushed.map((p) => p.text)).toEqual(["Sure."]);
    expect(t.talk.phase).toBe("speaking");
    expect(t.answered()).toBe(-1);
    // Its soul text showed as her voice began it.
    expect(t.lines[0]).toEqual({ text: "Sure.", at: t.voice.pushed[0]?.at });
    await t.run(6000);
    expect(t.voice.pushed.map((p) => p.text)).toEqual([
      "Sure.",
      "You have a meeting at three.",
      "And lunch at one.",
    ]);
    expect(t.lines.map((l) => l.text)).toEqual(t.voice.pushed.map((p) => p.text));
    await t.run(12000);
    expect(t.talk.phase).toBe("off");
  });

  test("a stop or a cut ends a streamed reply", async () => {
    const stopped = desk();
    stopped.talk.toggle(0);
    await stopped.run(1500);
    stopped.talk.cancel();
    expect(stopped.voice.stop).toHaveBeenCalled();
    expect(stopped.hush).toHaveBeenCalled();
    await stopped.run(6000);
    expect(stopped.voice.pushed.map((p) => p.text)).toEqual(["Sure."]);
    expect(stopped.talk.phase).toBe("off");

    const cut = desk();
    cut.talk.toggle(0);
    await cut.run(1500);
    cut.voice.cut("wait");
    expect(cut.voice.stop).toHaveBeenCalled();
    expect(cut.talk.phase).toBe("listening");
    await cut.run(2500);
    // The brain still streams; none of it is said after the cut.
    expect(cut.voice.pushed.map((p) => p.text)).toEqual(["Sure."]);
  });
});
