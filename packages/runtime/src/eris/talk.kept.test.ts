/**
 * Kept listening (ADR 0711): after a long press she listens again after every line with no click;
 * silence and a voice with no words pass without a line of hers; "stop" or "rest" ends it, with or
 * without hands-free use; an ear that cannot hear ends it once instead of asking again and again;
 * cancelling her turn ends it.
 */
import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import type { ErisState } from "./states";
import {
  type Ear,
  type HandsFreeHeard,
  NO_SPEECH_MS,
  NOTHING_LINES,
  type Opened,
  REFUSED_LINES,
  Talk,
  type TalkDeps,
} from "./talk";
import type { Kept } from "./talk-types";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

/** A microphone that is loud from `after` ms for 400 ms, and hears `words` from then on. */
function mic(words: string, after: number): Ear {
  let opened = -1;
  let now = 0;
  const heard = () => opened >= 0 && now - opened >= after;
  return {
    live: true,
    words: true,
    bands: (at) => {
      now = at;
      if (opened < 0) opened = at;
      return heard() && at - opened < after + 400 ? LOUD : SILENT;
    },
    interim: () => (heard() ? words : ""),
    close: async () => (heard() ? words : ""),
  };
}

function keeper(on = true) {
  const k = {
    kept: on,
    ended: 0,
    on: () => k.kept,
    end: () => {
      k.kept = false;
      k.ended++;
    },
    ends: (words: string) => words === "그만",
  };
  return k satisfies Kept;
}

/**
 * Her turn with kept listening; `free` answers heard lines as hands-free use would, on a desk where
 * her name opens her ear (the rail's Listening on).
 */
function desk(ears: Opened[], kept: Kept, free?: Record<string, HandsFreeHeard>) {
  const asked: string[] = [];
  const lines: string[] = [];
  const states: ErisState[] = [];
  let opened = 0;
  let woke = 0;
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
    woke: () => woke++,
    kept,
    ...(free
      ? {
          handsFree: () => ({
            hear: async (text: string, final: boolean) =>
              (final && free[text]) || { heard: "eris" as const, text },
          }),
          listensAgain: () => false,
        }
      : {}),
  };
  const talk = new Talk(deps);
  const run = async (until: number, step = 50) => {
    for (; now <= until; now += step) {
      talk.update(now);
      await flush();
    }
  };
  return {
    talk,
    run,
    asked,
    lines,
    states,
    opened: () => opened,
    woke: () => woke,
    now: () => now,
  };
}

describe("kept listening", () => {
  test("after her answer she listens again, with no click and no wake earcon", async () => {
    const kept = keeper();
    const t = desk([mic("오늘 날씨 어때", 100), mic("내일은", 100), mic("", 99999)], kept);
    t.talk.toggle(0);
    await t.run(8000);
    expect(t.asked).toEqual(["오늘 날씨 어때", "내일은"]);
    expect(t.opened()).toBe(3);
    expect(t.talk.phase).toBe("listening");
    // Only the press that started it played her wake earcon.
    expect(t.woke()).toBe(1);
    expect(kept.ended).toBe(0);
  });

  test("silence passes without a line of hers, and her ear opens again", async () => {
    const kept = keeper();
    const t = desk([mic("", 99999), mic("", 99999), mic("", 99999)], kept);
    t.talk.toggle(0);
    await t.run(NO_SPEECH_MS + 500);
    expect(t.lines).toEqual([]);
    expect(t.asked).toEqual([]);
    expect(t.opened()).toBe(2);
    expect(t.talk.phase).toBe("listening");
  });

  test("a voice with no words passes without “I didn't catch that”", async () => {
    const kept = keeper();
    const t = desk([mic("", 100), mic("", 99999)], kept);
    t.talk.toggle(0);
    await t.run(3000);
    expect(t.lines).not.toContain(NOTHING_LINES.ko);
    expect(t.opened()).toBe(2);
    expect(t.talk.phase).toBe("listening");
  });

  test("“그만” ends it without hands-free use: no answer, and her ear stays closed", async () => {
    const kept = keeper();
    const t = desk([mic("그만", 100), mic("", 99999)], kept);
    t.talk.toggle(0);
    await t.run(4000);
    expect(kept.ended).toBe(1);
    expect(t.asked).toEqual([]);
    expect(t.opened()).toBe(1);
    expect(t.talk.phase).toBe("off");
  });

  test("hands-free use ends it on “stop” or “rest”", async () => {
    const kept = keeper();
    const t = desk([mic("쉬어", 100), mic("", 99999)], kept, {
      쉬어: { heard: "quiet", ends: true },
    });
    t.talk.toggle(0);
    await t.run(4000);
    expect(kept.ended).toBe(1);
    expect(t.opened()).toBe(1);
    expect(t.talk.phase).toBe("off");
  });

  test("with hands-free use, a command that ran is followed by the next listen", async () => {
    const kept = keeper();
    const t = desk([mic("소리 줄여", 100), mic("", 99999)], kept, {
      "소리 줄여": { heard: "shown", line: "소리를 줄였어요", mark: "done" },
    });
    t.talk.toggle(0);
    await t.run(3000);
    expect(t.asked).toEqual([]);
    expect(t.opened()).toBe(2);
    expect(t.talk.phase).toBe("listening");
  });

  test("an ear that cannot open ends it once, with her one line, instead of asking again", async () => {
    const kept = keeper();
    const t = desk(["refused", "refused", "refused"], kept);
    t.talk.toggle(0);
    await t.run(6000);
    expect(kept.ended).toBe(1);
    expect(t.lines).toEqual([REFUSED_LINES.ko]);
    expect(t.opened()).toBe(1);
  });

  test("cancelling her turn ends it", async () => {
    const kept = keeper();
    const t = desk([mic("", 99999)], kept);
    t.talk.toggle(0);
    await t.run(500);
    t.talk.cancel();
    expect(kept.ended).toBe(1);
    await t.run(NO_SPEECH_MS + 1000);
    expect(t.opened()).toBe(1);
    expect(t.talk.phase).toBe("off");
  });

  test("off, a line is one turn as before", async () => {
    const t = desk([mic("", 99999), mic("", 99999)], keeper(false));
    t.talk.toggle(0);
    await t.run(NO_SPEECH_MS + 3000);
    expect(t.lines).toEqual([NOTHING_LINES.ko]);
    expect(t.opened()).toBe(1);
  });
});
