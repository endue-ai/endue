/**
 * Acceptance tests of #1261 (VC-03): four short earcons made here, each under 250 ms and never
 * louder than a quiet level; a mark calls for its own; the setting turns them off; her wake earcon
 * plays when the person starts a turn, never for a follow-up window or the next hands-free line.
 */
import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import { type Earcon, earconOf, earcons, NOTES, QUIET } from "./earcons";
import { type Ear, type HandsFreeHeard, Talk, type TalkDeps } from "./talk";

/** A Web Audio stand-in that keeps every tone it was asked for. */
function fakeAudio() {
  const tones: Array<{ hz: number; from: number; to: number; peak: number }> = [];
  let resumed = 0;
  const context = {
    state: "suspended",
    currentTime: 10,
    destination: {},
    resume: async () => {
      resumed++;
    },
    close: async () => {},
    createGain() {
      let peak = 0;
      const node = {
        gain: {
          setValueAtTime: (v: number) => {
            peak = Math.max(peak, v);
          },
          linearRampToValueAtTime: (v: number) => {
            peak = Math.max(peak, v);
          },
          exponentialRampToValueAtTime: () => {},
        },
        connect: (to: unknown) => to,
        peak: () => peak,
      };
      return node;
    },
    createOscillator() {
      const tone = { hz: 0, from: 0, to: 0, peak: 0 };
      let gain: { peak(): number } | undefined;
      return {
        type: "",
        frequency: {
          set value(hz: number) {
            tone.hz = hz;
          },
        },
        connect(to: { peak(): number }) {
          gain = to;
          return to;
        },
        start(at: number) {
          tone.from = at;
        },
        stop(at: number) {
          tone.to = at;
          tone.peak = gain?.peak() ?? 0;
          tones.push(tone);
        },
      };
    },
  };
  return { context: context as unknown as AudioContext, tones, resumed: () => resumed };
}

describe("earcons", () => {
  test("each of the four is under 250 ms, quiet, and the one its mark calls for", () => {
    const audio = fakeAudio();
    const sounds = earcons({ on: () => true, context: () => audio.context });
    const all: Earcon[] = ["wake", "done", "problem", "asking"];
    for (const earcon of all) {
      const before = audio.tones.length;
      sounds.play(earcon);
      const tones = audio.tones.slice(before);
      expect(tones.length, earcon).toBe(NOTES[earcon].length);
      const length = Math.max(...tones.map((t) => t.to)) - Math.min(...tones.map((t) => t.from));
      expect(length, earcon).toBeLessThan(0.25);
      for (const tone of tones) expect(tone.peak, earcon).toBeLessThanOrEqual(QUIET);
    }
    // Wake and asking are high, problem is low, asking is two tones.
    const [wake, done, problem, ...asking] = audio.tones;
    expect(wake?.hz).toBeGreaterThan(1000);
    expect(done?.to).toBeLessThan((done?.from ?? 0) + 0.06);
    expect(problem?.hz).toBeLessThan(500);
    expect(asking.map((t) => t.hz > 1000)).toEqual([true, true]);
    expect(audio.resumed()).toBeGreaterThan(0);
    const marks = ["done", "working", "asking", "problem"] as const;
    expect(marks.map(earconOf)).toEqual(["done", null, "asking", "problem"]);
  });

  test("a due promise has its own chime, under 250 ms a tone and never louder than QUIET", () => {
    // #1315 (JV-18): three rising tones, unlike asking's two equal ones.
    const audio = fakeAudio();
    const sounds = earcons({ on: () => true, context: () => audio.context });
    sounds.play("due");
    const tones = audio.tones;
    expect(tones).toHaveLength(NOTES.due.length);
    expect(tones).toHaveLength(3);
    const length = Math.max(...tones.map((t) => t.to)) - Math.min(...tones.map((t) => t.from));
    expect(length).toBeLessThan(0.25);
    for (const tone of tones) expect(tone.peak).toBeLessThanOrEqual(QUIET);
    const hz = tones.map((t) => t.hz);
    expect(hz).toEqual([...hz].sort((a, b) => a - b));
    expect(new Set(hz).size).toBe(3);
  });

  test("the setting turns them off, and no audio is made for nothing", () => {
    let made = 0;
    const sounds = earcons({
      on: () => false,
      context: () => {
        made++;
        return fakeAudio().context;
      },
    });
    sounds.play("done");
    expect(made).toBe(0);
    // Without Web Audio, nothing breaks.
    expect(() => earcons({ on: () => true, context: () => undefined }).play("wake")).not.toThrow();
  });
});

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

function mic(words: string): Ear {
  let opened = -1;
  let now = 0;
  const said = () => opened >= 0 && now - opened >= 100;
  return {
    live: true,
    words: true,
    bands: (at) => {
      now = at;
      if (opened < 0) opened = at;
      return at - opened >= 100 && at - opened < 500 ? LOUD : SILENT;
    },
    interim: () => (said() ? words : ""),
    close: async () => (said() ? words : ""),
  };
}

describe("her wake earcon", () => {
  test("plays when the person starts a turn, not for the window or the next line", async () => {
    for (const again of [false, true]) {
      let woke = 0;
      let opened = 0;
      const ears = [mic("소리 줄여"), mic("")];
      const done: HandsFreeHeard = { heard: "shown", line: "1", mark: "done" };
      const deps: TalkDeps = {
        lang: () => "ko",
        openEar: async () => ears[opened++] ?? "none",
        answer: async () => ({ text: "네." }),
        hearing: () => {},
        typeInstead: () => {},
        failed: () => {},
        line: () => 0,
        voice: () => null,
        setState: () => {},
        hush: () => {},
        handsFree: () => ({ hear: async (_t, final) => (final ? done : { heard: "quiet" }) }),
        // Where the end of a line opens her ear (`again`), or her name does with a window.
        listensAgain: () => again,
        followUp: () => 8,
        woke: () => woke++,
      };
      const talk = new Talk(deps);
      talk.toggle(0);
      // The first line ends by what was heard (ADR 0611), and the second ear opens after it.
      for (let now = 0; now <= 2500; now += 50) {
        talk.update(now);
        await flush();
      }
      expect(opened, `again: ${again}`).toBe(2);
      expect(woke, `again: ${again}`).toBe(1);
    }
  });
});
