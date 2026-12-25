/**
 * Acceptance tests of #1260 (VC-02): where her name opens her ear, a line that ran keeps it open
 * for the follow-up window, so the next line needs no name; silence through it ends it without a
 * word; "stop" and "rest" end it at once; 0 seconds is today's behaviour.
 */
import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import { followUpOf } from "./follow";
import type { ErisState } from "./states";
import { type Ear, type HandsFreeHeard, NO_SPEECH_MS, Talk, type TalkDeps } from "./talk";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

/** A microphone opened at the frame `talk` asks for it, that hears `words` from `after` ms on. */
function mic(words: string, after: number, closed: string[]) {
  let opened = -1;
  let now = 0;
  const ear: Ear = {
    live: true,
    words: true,
    bands: (at) => {
      now = at;
      if (opened < 0) opened = at;
      return at - opened >= after && at - opened < after + 400 ? LOUD : SILENT;
    },
    interim: () => (opened >= 0 && now - opened >= after ? words : ""),
    close: async () => {
      closed.push(words);
      return opened >= 0 && now - opened >= after ? words : "";
    },
  };
  return ear;
}

/** A desk whose wake engine opens her ear (`listensAgain` false), with hands-free use on. */
function desk(ears: Ear[], answers: Record<string, HandsFreeHeard>, seconds = 8, on = true) {
  const asked: string[] = [];
  const lines: string[] = [];
  const states: ErisState[] = [];
  const shown: string[] = [];
  let opened = 0;
  let now = 0;
  const deps: TalkDeps = {
    lang: () => "ko",
    openEar: async () => ears[opened++] ?? "none",
    answer: async (text) => {
      asked.push(text);
      return { text: "네." };
    },
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: (text) => {
      lines.push(text);
      return now;
    },
    voice: () => null,
    setState: (s) => states.push(s),
    hush: () => {},
    handsFree: () =>
      on
        ? { hear: async (text, final) => (final && answers[text]) || { heard: "quiet" } }
        : undefined,
    listensAgain: () => false,
    followUp: () => seconds,
    shown: (line) => shown.push(line),
  };
  const talk = new Talk(deps);
  const run = async (until: number, step = 50) => {
    for (; now <= until; now += step) {
      talk.update(now);
      await flush();
    }
  };
  return { talk, run, asked, lines, states, shown, opened: () => opened, now: () => now };
}

const done = (line: string): HandsFreeHeard => ({ heard: "shown", line, mark: "done" });

describe("the follow-up window", () => {
  test("a command that ran keeps her ear open, and the next line needs no name", async () => {
    const closed: string[] = [];
    const t = desk(
      [
        mic("크롬 왼쪽 절반", 100, closed),
        mic("메모 오른쪽 절반", 2000, closed),
        mic("", 0, closed),
      ],
      { "크롬 왼쪽 절반": done("1"), "메모 오른쪽 절반": done("2") },
    );
    t.talk.toggle(0);
    await t.run(1800);
    // The first line ran, and a second ear opened with no name.
    expect(t.shown).toEqual(["1"]);
    expect(t.opened()).toBe(2);
    expect(t.talk.phase).toBe("listening");
    await t.run(6000);
    // The line said in the window ran too, and opened the window again.
    expect(t.shown).toEqual(["1", "2"]);
    expect(t.opened()).toBe(3);
    expect(t.asked).toEqual([]);
  });

  test("silence through the window ends it without a word", async () => {
    const closed: string[] = [];
    const t = desk([mic("소리 줄여", 100, closed), mic("", 99999, closed)], {
      "소리 줄여": done("1"),
    });
    t.talk.toggle(0);
    await t.run(1800);
    expect(t.talk.phase).toBe("listening");
    const opened = t.now();
    // The window waits its 8 seconds, not her usual silence limit, and shows the time left.
    await t.run(opened + 4000);
    const left = t.talk.followLeft(t.now());
    expect(left).toBeGreaterThan(0.4);
    expect(left).toBeLessThan(0.6);
    await t.run(opened + 8000 + 300);
    expect(t.talk.phase).toBe("off");
    expect(t.talk.followLeft(t.now())).toBeNull();
    // No line of hers, no turn, no "I didn't catch that", and the window's ear is closed.
    expect(t.lines).toEqual([]);
    expect(t.asked).toEqual([]);
    expect(closed).toEqual(["소리 줄여", ""]);
    await t.run(opened + 20000);
    expect(t.opened()).toBe(2);
    expect(t.states.at(-1)).toBe("idle");
  });

  test("a window longer than her usual silence limit waits all of it", async () => {
    const t = desk([mic("소리 줄여", 100, []), mic("", 99999, [])], { "소리 줄여": done("1") }, 15);
    t.talk.toggle(0);
    await t.run(1800);
    const opened = t.now();
    await t.run(opened + NO_SPEECH_MS + 2000);
    expect(t.talk.phase).toBe("listening");
    await t.run(opened + 15000 + 300);
    expect(t.talk.phase).toBe("off");
  });

  test("her answer opens the window once she has said it", async () => {
    const line = "오늘 일정 알려 줘";
    const t = desk([mic(line, 100, []), mic("", 99999, [])], {
      [line]: { heard: "eris", text: line, line: `“${line}”`, mark: "working" },
    });
    t.talk.toggle(0);
    await t.run(1500);
    expect(t.opened()).toBe(1);
    await t.run(5000);
    expect(t.asked).toEqual([line]);
    expect(t.lines).toEqual(["네."]);
    expect(t.opened()).toBe(2);
    expect(t.talk.phase).toBe("listening");
  });

  test("stop and rest end the conversation: no window opens", async () => {
    for (const said of ["멈춰", "쉬어"]) {
      const t = desk([mic(said, 100, []), mic("", 99999, [])], {
        [said]: { ...done("1"), ends: true },
      });
      t.talk.toggle(0);
      await t.run(4000);
      expect(t.opened(), said).toBe(1);
      expect(t.talk.phase, said).toBe("off");
    }
  });

  test("0 seconds, Listening off, or a line that ran nothing opens no window", async () => {
    const off = desk(
      [mic("소리 줄여", 100, []), mic("", 99999, [])],
      { "소리 줄여": done("1") },
      0,
    );
    off.talk.toggle(0);
    await off.run(4000);
    expect(off.opened()).toBe(1);

    const quiet = desk([mic("음", 100, []), mic("", 99999, [])], {});
    quiet.talk.toggle(0);
    await quiet.run(4000);
    expect(quiet.opened()).toBe(1);

    const unheard = desk([mic("소리 줄여", 100, []), mic("", 99999, [])], {}, 8, false);
    unheard.talk.toggle(0);
    await unheard.run(6000);
    expect(unheard.asked).toEqual(["소리 줄여"]);
    expect(unheard.opened()).toBe(1);
  });

  test("the setting reads as whole seconds from 0 to 15, 8 when unusable", () => {
    expect([0, 5, 8, 15, 30, -1, 4.6].map(followUpOf)).toEqual([0, 5, 8, 15, 15, 0, 5]);
    expect([undefined, "8", Number.NaN].map(followUpOf)).toEqual([8, 8, 8]);
  });
});
