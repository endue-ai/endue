/**
 * Acceptance tests of ADR 0920 and ADR 0918 in the island's view (`hud.ts`). Her question in front
 * comes with Allow and Don't allow, at rest with the question itself in place of "a question
 * waits"; a press types the answer for the person, as a line typed on the island does, and a press
 * on a question that left the front types nothing. Her ear goes with every view, her turn's too, so
 * the island keeps one shape while Listening is on. The odd cases: no island, Listening off, a
 * closed island, a question answered meanwhile, a turn of hers with a question in it.
 */
import { describe, expect, test } from "vitest";
import { ManualClock } from "../clock";
import { Hud, type HudAct, type HudDeps, type HudView } from "./hud";
import type { HudAnswers } from "./hud-view";
import type { IslandNow } from "./island";

const RESTS: IslandNow = {
  standing: { ring: "asking", who: [], going: 0, total: 0, done: 0, waiting: 1 },
  line: "답할 질문이 1개 있어요",
};
const ANSWERS: HudAnswers = { id: "approval:c1", yes: "허용", no: "허용 안 함" };
const QUESTION = "컴퓨터 조작: 브라우저 앞으로 가져오기. 진행할까요?";

function setup(over: Partial<HudDeps> = {}) {
  const clock = new ManualClock();
  const sent: Array<HudView | null> = [];
  let press: (act: HudAct) => void = () => {};
  const typed: string[] = [];
  const state = {
    listening: false,
    ear: "off" as "off" | "hearing" | "deaf",
    front: { answers: ANSWERS, line: QUESTION } as
      | { answers: HudAnswers; line: string }
      | undefined,
  };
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
    island: { on: () => true, now: () => RESTS, ear: () => state.ear },
    say: async (text) => void typed.push(text),
    asking: () => state.front,
    answer: (id, yes) =>
      state.front && id === state.front.answers.id ? (yes ? "응" : "아니") : undefined,
    ...over,
  });
  hud.refresh();
  return { clock, hud, state, typed, last: () => sent.at(-1), press: (act: HudAct) => press(act) };
}

describe("her question on the island, answered with a press", () => {
  test("at rest it says the question itself, with Allow and Don't allow", () => {
    const { last } = setup();
    expect(last()).toMatchObject({ rest: true, ring: "asking", line: QUESTION, answers: ANSWERS });
  });

  test("in her turn the buttons go with what she says, which already asks it", () => {
    const { hud, state, last } = setup();
    state.listening = true;
    hud.woke();
    hud.tick("thinking", null);
    hud.shown(QUESTION, "asking");
    // Her turn waits on the gate: still thinking, the question on the line, the buttons under it.
    expect(last()).toMatchObject({ ring: "thinking", line: QUESTION, answers: ANSWERS });
    hud.tick("off", null);
    expect(last()).toMatchObject({ ring: "asking", line: QUESTION, answers: ANSWERS });
    expect(last()?.rest).toBeUndefined();
  });

  test("a press types the answer for the person, as a line typed on the island", async () => {
    const { press, typed, state, hud, last } = setup();
    press({ act: "answer", id: "approval:c1", yes: true });
    press({ act: "answer", id: "approval:c1", yes: false });
    await new Promise((done) => setTimeout(done, 0));
    expect(typed).toEqual(["응", "아니"]);
    // Answered, the question leaves the front and its buttons go.
    state.front = undefined;
    hud.refresh();
    expect(last()?.answers).toBeUndefined();
    expect(last()?.line).toBe(RESTS.line);
  });

  test("a press on a question that left the front, or one never asked, types nothing", async () => {
    const { press, typed, state } = setup();
    press({ act: "answer", id: "approval:other", yes: true });
    state.front = undefined;
    press({ act: "answer", id: "approval:c1", yes: true });
    await new Promise((done) => setTimeout(done, 0));
    expect(typed).toEqual([]);
  });

  test("no island, no buttons: the question has nowhere to show", () => {
    const { last } = setup({ island: { on: () => false, now: () => RESTS } });
    expect(last() ?? null).toBeNull();
  });
});

describe("her ear on every view of the island (ADR 0918)", () => {
  test("goes with her turn, not only at rest, while Listening is on", () => {
    const { hud, state, last } = setup({ asking: () => undefined });
    state.listening = true;
    state.ear = "hearing";
    hud.refresh();
    expect(last()).toMatchObject({ rest: true, ear: "hearing" });
    hud.woke();
    hud.tick("listening", null);
    hud.hearing("move my 3 pm");
    expect(last()).toMatchObject({ ring: "listening", ear: "hearing" });
    hud.tick("thinking", null);
    expect(last()).toMatchObject({ ring: "thinking", heard: "move my 3 pm", ear: "hearing" });
    state.ear = "deaf";
    hud.refresh();
    expect(last()?.ear).toBe("deaf");
  });

  test("says off when Listening is off, and nothing where the island has no ear", () => {
    const { last } = setup({ asking: () => undefined });
    expect(last()?.ear).toBe("off");
    const bare = setup({ asking: () => undefined, island: { on: () => true, now: () => RESTS } });
    expect(bare.last()?.ear).toBeUndefined();
  });
});
