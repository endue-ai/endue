/**
 * Acceptance tests of a line typed on her island over other apps (`hud-typed.ts`): it goes to her
 * as one typed on the desk does; while it waits the island at rest says what she is at; her answer
 * shows whole, with Listening off too, for as long as it takes to read; then the island rests. The
 * odd cases: a blank line, two lines at once, a turn that fails or ends without a word, an answer
 * of many lines or too long, her own words no one typed for, a closed island, a question of hers.
 */
import { describe, expect, test } from "vitest";
import { ManualClock } from "../clock";
import { Hud, type HudAct, type HudDeps, type HudView, LINGER_MS, READING_MS } from "./hud";
import { ANSWER_MAX, ANSWER_MS } from "./hud-typed";
import type { IslandNow } from "./island";

const RESTS: IslandNow = {
  standing: { ring: "rest", who: [], going: 0, total: 0, done: 0, waiting: 0 },
  line: "Eris가 쉬고 있어요",
};

function setup(over: Partial<HudDeps> = {}) {
  const clock = new ManualClock();
  const sent: Array<HudView | null> = [];
  let press: (act: HudAct) => void = () => {};
  const lines: Array<{ text: string; end: () => void; fail: () => void }> = [];
  const state = { listening: false, now: RESTS };
  let listens = 0;
  const hud = new Hud({
    host: {
      show: (view) => sent.push(view),
      acts: (listener) => {
        press = listener;
        return () => {};
      },
    },
    on: () => state.listening,
    lang: () => "ko",
    clock,
    island: { on: () => true, now: () => state.now },
    say: (text) =>
      new Promise((resolve, reject) =>
        lines.push({ text, end: () => resolve(undefined), fail: () => reject(new Error("no")) }),
      ),
    listen: () => {
      listens += 1;
    },
    ...over,
  });
  hud.refresh();
  return {
    clock,
    hud,
    state,
    lines,
    last: () => sent.at(-1),
    sent: () => sent.length,
    say: (text: string) => press({ act: "say", text }),
    press: (act: HudAct) => press(act),
    listens: () => listens,
    settled: () => new Promise((done) => setTimeout(done, 0)),
  };
}

describe("a line typed on her island", () => {
  test("goes to her, and the island says she is at it until the turn ends", async () => {
    const { say, last, lines, settled } = setup();
    say("  3개 에이전트에게 인사남겨줘 ");
    expect(lines.map((l) => l.text)).toEqual(["3개 에이전트에게 인사남겨줘"]);
    expect(last()).toMatchObject({
      ring: "working",
      rest: true,
      work: [{ what: "3개 에이전트에게 인사남겨줘" }],
    });
    expect(last()?.line).not.toBe(RESTS.line);
    lines[0]?.end();
    await settled();
    expect(last()).toMatchObject({ ring: "rest", line: RESTS.line });
    expect(last()?.work).toBeUndefined();
  });

  test("gives way to what her task says, and to a question that waits", () => {
    const { say, state, hud, last } = setup();
    say("정리해줘");
    const work = [{ what: "정리해줘", now: "Slack" }];
    state.now = { ...RESTS, standing: { ...RESTS.standing, ring: "working" }, work };
    hud.refresh();
    expect(last()?.work).toEqual(work);
    state.now = { ...RESTS, standing: { ...RESTS.standing, ring: "asking" }, line: "답 1개" };
    hud.refresh();
    expect(last()).toMatchObject({ ring: "asking", line: "답 1개" });
  });

  test("her answer shows whole with Listening off, for as long as it takes to read", async () => {
    const { say, hud, last, lines, clock, settled } = setup();
    say("인사해줘");
    const answer = `안녕하세요!\n\n  - Codex: 인사했어요\n  - Claude Code: 인사했어요 ${"가".repeat(200)}`;
    hud.said(answer);
    expect(last()).toMatchObject({ ring: "done", typed: true });
    expect(last()?.rest).toBeUndefined();
    expect(last()?.line.split("\n")).toHaveLength(3);
    lines[0]?.end();
    await settled();
    const long = (last()?.line.length ?? 0) * READING_MS;
    expect(long).toBeGreaterThan(LINGER_MS);
    clock.advance(long - 1);
    expect(last()?.typed).toBe(true);
    clock.advance(2);
    expect(last()).toMatchObject({ ring: "rest", rest: true });
  });

  test("a short answer stays as long as any result, and a long one is cut and goes in the end", () => {
    const { say, hud, last, clock } = setup();
    say("응?");
    hud.said("네");
    clock.advance(LINGER_MS - 1);
    expect(last()?.line).toBe("네");
    clock.advance(2);
    expect(last()?.rest).toBe(true);
    say("길게");
    hud.said("👋".repeat(ANSWER_MAX * 2));
    expect([...(last()?.line ?? "")]).toHaveLength(ANSWER_MAX);
    clock.advance(ANSWER_MS + 1);
    expect(last()?.rest).toBe(true);
  });

  test("a turn that fails says so where it was asked", () => {
    const { say, hud, last } = setup();
    say("열어줘");
    hud.said("Eris가 응답하지 못했습니다.", true);
    expect(last()).toMatchObject({ ring: "problem", typed: true });
  });

  test("what she says on her own, with no line waiting, shows no more than before", async () => {
    const { say, hud, last, lines, settled, clock } = setup();
    hud.said("회의 10분 전이에요");
    expect(last()?.ring).toBe("rest");
    say("인사해줘");
    lines[0]?.end();
    await settled();
    hud.said("회의 5분 전이에요");
    clock.advance(1);
    expect(last()).toMatchObject({ ring: "rest", line: RESTS.line });
  });

  test("two lines at once each wait for their own turn", async () => {
    const { say, hud, last, lines, settled } = setup();
    say("하나");
    say("둘");
    expect(last()?.work).toEqual([{ what: "둘" }]);
    lines[1]?.end();
    await settled();
    expect(last()?.work).toEqual([{ what: "하나" }]);
    hud.said("하나 했어요");
    expect(last()?.line).toBe("하나 했어요");
    lines[0]?.fail();
    await settled();
    expect(last()?.typed).toBe(true);
  });

  test("a blank line sends nothing, and a closed island opens for the next line's answer", () => {
    const { say, press, hud, last, lines } = setup();
    say("   ");
    expect(lines).toHaveLength(0);
    say("하나");
    press({ act: "close" });
    hud.said("했어요");
    expect(last()?.rest).toBe(true);
    say("둘");
    hud.said("둘 했어요");
    expect(last()).toMatchObject({ line: "둘 했어요", typed: true });
  });

  test("her ear opening for a turn takes the answer away", () => {
    const { say, hud, last, state } = setup();
    state.listening = true;
    say("하나");
    hud.said("했어요");
    hud.woke();
    hud.tick("listening", null);
    expect(last()).toMatchObject({ ring: "listening", line: "" });
    expect(last()?.typed).toBeUndefined();
  });

  test("a line that begins is told of once, and shows nothing until it is sent (ADR 0982)", () => {
    let begun = 0;
    const { press, say, last, hud, sent } = setup({
      begin: () => {
        begun += 1;
      },
    });
    const before = sent();
    press({ act: "type" });
    expect(begun).toBe(1);
    expect(sent()).toBe(before);
    expect(last()).toMatchObject({ ring: "rest", line: RESTS.line });
    say("응?");
    hud.said("네");
    expect(begun).toBe(1);
    // An answer that stands is not taken away by the next line's first key.
    press({ act: "type" });
    expect(last()).toMatchObject({ line: "네", typed: true });
    expect(begun).toBe(2);
  });

  test("Listening is turned on and off from it, and a host that takes no line gets none", () => {
    const { press, listens } = setup();
    press({ act: "listen" });
    expect(listens()).toBe(1);
    const bare = setup({ say: undefined, listen: undefined });
    bare.say("하나");
    bare.press({ act: "listen" });
    bare.press({ act: "type" });
    expect(bare.last()?.ring).toBe("rest");
  });
});
