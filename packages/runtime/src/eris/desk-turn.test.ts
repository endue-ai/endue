/**
 * Acceptance tests of #1826 (ADR 0871): the turn the desk's page shows, one per desk, and what her
 * seat says of it: the words she hears ("Listening" before the first), while she thinks how far
 * along she is, else what she does behind, else the words she took, else "Thinking"; her line once
 * she speaks, answers, asks or fails; a numbered list's choices when no line came with them.
 */
import { describe, expect, test, vi } from "vitest";
import { turnFor, turnLine } from "./desk-turn";
import type { HudView } from "./hud";

const view = (over: Partial<HudView>): HudView => ({
  ring: "listening",
  heard: "",
  line: "",
  follow: 0,
  choices: [],
  lang: "en",
  ...over,
});
const words = { listening: "Listening", thinking: "Thinking" };

describe("one turn per desk", () => {
  test("the same store gives the same turn, another store another", () => {
    const store = {};
    expect(turnFor(store)).toBe(turnFor(store));
    expect(turnFor({})).not.toBe(turnFor(store));
    expect(turnFor({}).view()).toBeNull();
  });

  test("a listener hears a change once, never a repeat, and stops when it lets go", () => {
    const turn = turnFor({});
    const heard = vi.fn();
    const off = turn.watch(heard);
    turn.set(null);
    expect(heard).not.toHaveBeenCalled();
    turn.set(view({ heard: "Find" }));
    turn.set(view({ heard: "Find" }));
    expect(heard).toHaveBeenCalledTimes(1);
    expect(turn.view()?.heard).toBe("Find");
    turn.set(view({ heard: "Find the contract" }));
    expect(heard).toHaveBeenCalledTimes(2);
    off();
    turn.set(null);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(turn.view()).toBeNull();
  });

  test("a listener that lets go while others hear does not stop them", () => {
    const turn = turnFor({});
    const second = vi.fn();
    let off = () => {};
    off = turn.watch(() => off());
    turn.watch(second);
    turn.set(view({}));
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("what her seat says of the turn", () => {
  test("no turn, no line: the seat says how the work stands", () => {
    expect(turnLine(null, words)).toBeNull();
    expect(turnLine(view({ ring: "done", line: "" }), words)).toBeNull();
  });

  test("listening: the words so far, else that she listens", () => {
    expect(turnLine(view({}), words)).toEqual({ turn: "listening", line: "Listening" });
    expect(turnLine(view({ heard: "Jamie가 지난주에 보낸 계약서" }), words)).toEqual({
      turn: "listening",
      line: "Jamie가 지난주에 보낸 계약서",
    });
  });

  test("thinking: how far along, else what she does behind, else the words she took", () => {
    const thinking = (over: Partial<HudView>) =>
      turnLine(view({ ring: "thinking", ...over }), words);
    expect(thinking({})).toEqual({ turn: "thinking", line: "Thinking" });
    expect(thinking({ heard: "Find the contract" })?.line).toBe("Find the contract");
    expect(thinking({ heard: "Find", behind: { text: "Working in Mail" } })?.line).toBe(
      "Working in Mail",
    );
    expect(
      thinking({
        heard: "Find",
        behind: { text: "Working in Mail" },
        progress: { text: "Looking in Mail and Files", percent: 40 },
      })?.line,
    ).toBe("Looking in Mail and Files");
  });

  test("speaking, done, working, asking and a problem say her line in their own tone", () => {
    for (const ring of ["speaking", "done", "working", "asking", "problem"] as const)
      expect(turnLine(view({ ring, line: "Here it is." }), words)).toEqual({
        turn: ring,
        line: "Here it is.",
      });
    // She speaks before her line came: the words she took stay.
    expect(turnLine(view({ ring: "speaking", heard: "Find it" }), words)?.line).toBe("Find it");
  });

  test("what two Erises say reads with who said it, the newest line, else what they do", () => {
    const state = "지민 님의 Eris와 맞추는 중";
    const lines = [
      { text: "다음 주 저녁은 화 · 수 · 목이 비어요", mine: true, who: "내 Eris" },
      { text: "화는 안 되고, 수 · 목 7시가 좋아요", who: "지민의 Eris" },
    ];
    const said = (subtitles?: HudView["subtitles"]) =>
      turnLine(view({ ring: "working", state, ...(subtitles ? { subtitles } : {}) }), words)?.line;
    expect(said()).toBe(state);
    expect(said({ app: "", lines: [] })).toBe(state);
    expect(said({ app: "", lines })).toBe("지민의 Eris · 화는 안 되고, 수 · 목 7시가 좋아요");
  });

  test("a numbered list with no line says its choices", () => {
    expect(
      turnLine(view({ ring: "asking", choices: ["Taxi receipt", "Lunch receipt"] }), words),
    ).toEqual({ turn: "asking", line: "1 Taxi receipt · 2 Lunch receipt" });
  });

  test("what the island shows at rest is no turn", () => {
    for (const ring of ["rest", "timer", "due", "marks", "subtitles"] as const)
      expect(turnLine(view({ ring, line: "Eris is resting" }), words)).toBeNull();
  });
});
