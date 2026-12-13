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

async function rig(work: Work = "working") {
  const m = mic();
  const ear = new WorkEar(m.open, () => "ko");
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
