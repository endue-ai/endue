// The person's protocols as the setting holds them (ADR 0622): what is well formed is kept, a
// phrase matches with the words a request ends with, and "<routine> 실행" names a routine.
import { describe, expect, it } from "vitest";
import {
  MAX_PHRASES,
  MAX_STEPS,
  phraseKey,
  protocolOf,
  protocolsOf,
  routineRunOf,
  routinesNamed,
} from "./protocols";

const line = (text: string) => ({ kind: "line", text });

describe("protocols in the setting", () => {
  it("keeps what is well formed and leaves the rest out", () => {
    const kept = protocolsOf([
      {
        phrase: "작업 모드",
        steps: [line("터미널 열어"), { kind: "routine", id: "r1", name: "아침" }],
      },
      { phrase: "", steps: [line("a")] },
      { phrase: "no steps", steps: [] },
      {
        phrase: "bad step",
        steps: [{ kind: "agent", source: "elsewhere", agent: "a", name: "A", task: "t" }],
      },
      { phrase: "x".repeat(61), steps: [line("a")] },
      { phrase: "too many", steps: Array.from({ length: MAX_STEPS + 1 }, () => line("a")) },
      { phrase: "wins", steps: [{ ...line("a"), goOn: true }], wins: true },
      "junk",
    ]);
    expect(kept.map((p) => p.phrase)).toEqual(["작업 모드", "wins"]);
    expect(kept[1]).toEqual({
      phrase: "wins",
      steps: [{ kind: "line", text: "a", goOn: true }],
      wins: true,
    });
    expect(protocolsOf({})).toEqual([]);
  });

  it("caps the phrases at fifty", () => {
    const many = Array.from({ length: MAX_PHRASES + 5 }, (_, i) => ({
      phrase: `p${i}`,
      steps: [line("a")],
    }));
    expect(protocolsOf(many)).toHaveLength(MAX_PHRASES);
  });
});

describe("a phrase in a line", () => {
  const protocols = protocolsOf([
    { phrase: "작업 모드", steps: [line("a")] },
    { phrase: "Work mode", steps: [line("b")] },
    { phrase: "集中モード", steps: [line("c")] },
  ]);

  it("matches the whole line, with the endings a request adds", () => {
    expect(protocolOf("작업 모드", protocols)?.phrase).toBe("작업 모드");
    expect(protocolOf("작업모드 시작해 줘.", protocols)?.phrase).toBe("작업 모드");
    expect(protocolOf("작업 모드 시작", protocols)?.phrase).toBe("작업 모드");
    expect(protocolOf("work mode, please!", protocols)?.phrase).toBe("Work mode");
    expect(protocolOf("集中モードお願い", protocols)?.phrase).toBe("集中モード");
  });

  it("does not match a line that only holds the phrase", () => {
    expect(protocolOf("작업 모드가 뭐야", protocols)).toBeUndefined();
    expect(protocolOf("turn work mode off", protocols)).toBeUndefined();
    expect(protocolOf("", protocols)).toBeUndefined();
  });

  it("compares lower case with no spaces or closing punctuation", () => {
    expect(phraseKey("Work  Mode!")).toBe(phraseKey("work mode"));
  });
});

describe("a routine by name", () => {
  it("reads the run words of the six languages", () => {
    expect(routineRunOf("아침 루틴 실행해 줘")).toBe("아침 루틴");
    expect(routineRunOf("아침 루틴 돌려")).toBe("아침 루틴");
    expect(routineRunOf("run Morning")).toBe("Morning");
    expect(routineRunOf("朝の準備 実行して")).toBe("朝の準備");
    expect(routineRunOf("运行早晨")).toBe("早晨");
    expect(routineRunOf("lance Matin")).toBe("Matin");
    expect(routineRunOf("starte Morgen")).toBe("Morgen");
    expect(routineRunOf("running late")).toBeUndefined();
    expect(routineRunOf("what time is it")).toBeUndefined();
  });

  it("finds every routine a name means", () => {
    const routines = [
      { id: "1", name: "Morning" },
      { id: "2", name: "morning" },
      { id: "3", name: "Evening" },
    ];
    expect(routinesNamed("MORNING", routines).map((r) => r.id)).toEqual(["1", "2"]);
    expect(routinesNamed("Night", routines)).toEqual([]);
  });
});
