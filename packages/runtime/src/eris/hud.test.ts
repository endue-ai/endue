/**
 * Acceptance tests of #1262 (VC-04): the small HUD over other apps hears what her spoken turn does.
 * It hides at rest and while Listening or the setting is off; it shows when her ear opens for a
 * turn the person started (her name, a click, her shortcut: `woke`, ADR 0602), with the
 * words heard so far, while she thinks and speaks; a result stays about 3 s (a line waiting for a
 * yes or a number longer), then it hides on its own; the follow-up window shows with its time; a
 * numbered list shows as choices and a choice picked on it is heard as its number; closed, it stays
 * hidden until her ear opens again; nothing is sent twice.
 */
import { describe, expect, test } from "vitest";
import { ManualClock } from "../clock";
import {
  ASKING_MS,
  Hud,
  type HudAct,
  type HudDeps,
  type HudHost,
  type HudView,
  LINGER_MS,
  withHud,
} from "./hud";
import type { HandsFreeHeard } from "./talk-types";

function setup(over: Partial<HudDeps> = {}) {
  const clock = new ManualClock();
  const sent: Array<HudView | null> = [];
  const acts = new Set<(act: HudAct) => void>();
  let resets = 0;
  const host: HudHost = {
    show: (view) => sent.push(view),
    reset: () => {
      resets++;
    },
    acts: (listener) => {
      acts.add(listener);
      return () => acts.delete(listener);
    },
  };
  let on = true;
  const heard: number[] = [];
  const shown: string[] = [];
  const hud = new Hud({
    host,
    on: () => on,
    lang: () => "ko",
    clock,
    hear: async (n): Promise<HandsFreeHeard> => {
      heard.push(n);
      return { heard: "shown", line: `“${n}”`, mark: "done" };
    },
    shown: (line) => shown.push(line),
    windowMs: () => 8000,
    ...over,
  });
  const last = () => sent.at(-1);
  return {
    clock,
    hud,
    sent,
    last,
    heard,
    shown,
    resets: () => resets,
    press: (act: HudAct) => {
      for (const listener of acts) listener(act);
    },
    setOn: (value: boolean) => {
      on = value;
      hud.refresh();
    },
  };
}

describe("when the HUD shows", () => {
  test("at rest nothing is shown", () => {
    const { hud, sent } = setup();
    hud.tick("off", null);
    expect(sent.filter((v) => v !== null)).toEqual([]);
  });

  test("her ear opening shows it listening, then the words heard so far", () => {
    const { hud, last } = setup();
    hud.tick("off", null);
    hud.woke();
    hud.tick("listening", null);
    expect(last()).toMatchObject({ ring: "listening", heard: "", line: "", lang: "ko" });
    hud.hearing("스크린샷");
    expect(last()).toMatchObject({ ring: "listening", heard: "스크린샷" });
  });

  test("it shows while she thinks and speaks", () => {
    const { hud, last } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.tick("thinking", null);
    expect(last()?.ring).toBe("thinking");
    hud.said("오늘 일정은 두 개예요.");
    hud.tick("speaking", null);
    expect(last()).toMatchObject({ ring: "speaking", line: "오늘 일정은 두 개예요." });
  });

  test("with Listening or the setting off it hides", () => {
    const { hud, last, setOn } = setup();
    hud.woke();
    hud.tick("listening", null);
    expect(last()).not.toBeNull();
    setOn(false);
    expect(last()).toBeNull();
    hud.hearing("열어");
    expect(last()).toBeNull();
  });

  test("hands-free listening that never stops shows only once words come", () => {
    const { hud, clock, last } = setup();
    // Each line ends at rest and her ear opens again by itself: no turn the person started.
    hud.tick("listening", null);
    hud.tick("thinking", null);
    hud.tick("off", null);
    hud.tick("listening", null);
    clock.advance(LINGER_MS + 10);
    expect(last() ?? null).toBeNull();
    hud.hearing("슬랙");
    expect(last()?.heard).toBe("슬랙");
  });
});

describe("how long a result stays", () => {
  test("a result stays about 3 s, then hides without another frame", () => {
    const { hud, clock, last } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.hearing("스크린샷");
    hud.shown("“스크린샷”", "done");
    hud.tick("off", null);
    expect(last()).toMatchObject({ ring: "done", line: "“스크린샷”", heard: "" });
    clock.advance(LINGER_MS - 100);
    expect(last()).not.toBeNull();
    clock.advance(200);
    expect(last()).toBeNull();
  });

  test("a line waiting for a number stays longer and keeps the number in its line", () => {
    const { hud, clock, last } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.shown("“보내 47”라고 말해 주세요.", "asking");
    hud.tick("off", null);
    expect(last()).toMatchObject({ ring: "asking", line: "“보내 47”라고 말해 주세요." });
    clock.advance(LINGER_MS + 100);
    expect(last()).not.toBeNull();
    clock.advance(ASKING_MS);
    expect(last()).toBeNull();
  });

  test("a problem and her failed turn show as problems", () => {
    const { hud, last } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.shown("“스택”을 찾지 못했어요.", "problem");
    hud.tick("off", null);
    expect(last()?.ring).toBe("problem");
    hud.tick("listening", null);
    hud.said("연결이 끊겼어요.", true);
    hud.tick("off", null);
    expect(last()).toMatchObject({ ring: "problem", line: "연결이 끊겼어요." });
  });

  test("after her spoken reply it stays about 3 s from when she stopped speaking", () => {
    const { hud, clock, last } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.tick("thinking", null);
    hud.said("네, 알겠어요.");
    hud.tick("speaking", null);
    clock.advance(LINGER_MS * 2);
    expect(last()?.ring).toBe("speaking");
    hud.tick("off", null);
    expect(last()?.ring).toBe("done");
    clock.advance(LINGER_MS + 10);
    expect(last()).toBeNull();
  });

  test("a long line is cut to one line", () => {
    const { hud, last } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.said(`${"가".repeat(300)}\n다음 줄`);
    const line = last()?.line ?? "";
    expect(line.length).toBeLessThanOrEqual(140);
    expect(line).not.toContain("\n");
  });
});

describe("the follow-up window", () => {
  test("it shows listening with the time the window had when it opened", () => {
    const { hud, clock, last, sent } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.shown("“스크린샷”", "done");
    hud.tick("thinking", null);
    // Talk says the share of the window left; the HUD sends its length once, as it opens.
    hud.tick("listening", 1);
    expect(last()).toMatchObject({ ring: "listening", follow: 8000, line: "“스크린샷”" });
    const count = sent.length;
    // The countdown itself is the page's: nothing is sent as it runs.
    clock.advance(1000);
    hud.tick("listening", 0.875);
    clock.advance(1000);
    hud.tick("listening", 0.75);
    expect(sent.length).toBe(count);
    // The window closes on silence: back to rest, the result's time is long over.
    clock.advance(6000);
    hud.tick("off", null);
    expect(last()).toBeNull();
  });
});

describe("choices and the person's acts", () => {
  test("a numbered list shows as choices and a picked one is heard as its number", async () => {
    const { hud, last, press, heard, shown } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.hearing("스택 열어");
    hud.choices(["Slack", "Stocks", "Stickies", "a", "b", "c", "d", "e"]);
    expect(last()?.choices).toEqual(["Slack", "Stocks", "Stickies", "a", "b", "c"]);
    press({ act: "pick", n: 2 });
    await Promise.resolve();
    await Promise.resolve();
    expect(heard).toEqual([2]);
    expect(shown).toEqual(["“2”"]);
    // The next words start over: the list is gone.
    hud.hearing("다음");
    expect(last()?.choices).toEqual([]);
  });

  test("closed on the HUD, it stays hidden until her ear opens again", () => {
    const { hud, last, press } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.hearing("열어");
    press({ act: "close" });
    expect(last()).toBeNull();
    hud.shown("“열어”", "done");
    expect(last()).toBeNull();
    hud.tick("off", null);
    hud.woke();
    hud.tick("listening", null);
    expect(last()?.ring).toBe("listening");
  });

  test("nothing is sent twice", () => {
    const { hud, sent } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.tick("listening", null);
    hud.hearing("열어");
    hud.hearing("열어");
    hud.tick("listening", null);
    const shown = sent.map((v) => JSON.stringify(v));
    expect(new Set(shown).size).toBe(shown.length);
  });

  test("without a host nothing happens", () => {
    const { hud } = setup({ host: undefined });
    hud.woke();
    hud.tick("listening", null);
    hud.hearing("열어");
    expect(hud.view()).toBeNull();
  });
});

describe("withHud", () => {
  test("what her lines show reaches the HUD too", () => {
    const { hud, last } = setup();
    const calls: string[] = [];
    const said = {
      hearing: (words: string) => calls.push(`hearing ${words}`),
      shown: (line: string, mark: string) => calls.push(`shown ${line} ${mark}`),
      say: (line: string) => {
        calls.push(`say ${line}`);
        return true;
      },
      fail: (line: string, _reason: string) => calls.push(`fail ${line}`),
      other: () => "kept",
    };
    const wrapped = withHud(said, hud);
    hud.woke();
    hud.tick("listening", null);
    wrapped.hearing("열어");
    expect(last()?.heard).toBe("열어");
    wrapped.shown("“열어”", "done");
    expect(last()?.line).toBe("“열어”");
    expect(wrapped.say("좋아요")).toBe(true);
    expect(last()?.line).toBe("좋아요");
    wrapped.fail("안 됐어요", "failed");
    expect(last()).toMatchObject({ ring: "problem", line: "안 됐어요" });
    expect(wrapped.other()).toBe("kept");
    expect(calls).toEqual(["hearing 열어", "shown “열어” done", "say 좋아요", "fail 안 됐어요"]);
  });
});

// #1322 (JV-25): how far along her task is, under her line while she thinks.
describe("the HUD's progress", () => {
  test("shows while she thinks, and goes when she speaks", () => {
    const { hud, sent } = setup();
    hud.woke();
    hud.tick("thinking", null);
    hud.progress({ text: "3개 중 1개 · 33%", percent: 33 });
    expect(sent.at(-1)?.progress).toEqual({ text: "3개 중 1개 · 33%", percent: 33 });
    hud.tick("speaking", null);
    expect(sent.at(-1)?.progress).toBeUndefined();
    hud.tick("thinking", null);
    hud.progress(null);
    expect(sent.at(-1)?.progress).toBeUndefined();
  });
});
