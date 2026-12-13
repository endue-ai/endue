// Teaching a protocol in words (ADR 0622): the phrase and steps in six languages, what kind each
// step is, "even if it fails", and what is refused.
import { describe, expect, it } from "vitest";
import { type Known, refusalOf, stepOf, stepText, teachingOf } from "./protocol-teach";

const known: Known = {
  routines: [
    { id: "r-am", name: "아침" },
    { id: "r-en", name: "Morning" },
  ],
  agents: [
    { source: "local", id: "codex", name: "Codex" },
    { source: "endue", id: "ag-1", name: "Writer" },
  ],
};

describe("a teaching line", () => {
  it("reads the phrase and steps in six languages", () => {
    expect(
      teachingOf(
        "작업 모드라고 하면 터미널 열어, 방해 금지 켜, 그리고 codex에게 테스트 돌려 달라고 해",
      ),
    ).toEqual({
      phrase: "작업 모드",
      steps: ["터미널 열어", "방해 금지 켜", "codex에게 테스트 돌려 달라고 해"],
      wins: false,
    });
    expect(
      teachingOf("When I say work mode, open Terminal, then turn on Do Not Disturb.")?.steps,
    ).toEqual(["open Terminal", "turn on Do Not Disturb"]);
    expect(
      teachingOf("集中モードと言ったら、ターミナルを開いて、それから音楽を止めて"),
    ).toMatchObject({
      phrase: "集中モード",
      steps: ["ターミナルを開いて", "音楽を止めて"],
    });
    expect(teachingOf("我说工作模式的时候，打开终端，然后关掉音乐")).toMatchObject({
      phrase: "工作模式",
      steps: ["打开终端", "关掉音乐"],
    });
    expect(
      teachingOf("Quand je dis mode travail, ouvre le Terminal, puis coupe la musique"),
    ).toMatchObject({
      phrase: "mode travail",
      steps: ["ouvre le Terminal", "coupe la musique"],
    });
    expect(
      teachingOf("Wenn ich Arbeitsmodus sage, öffne das Terminal, dann stopp die Musik"),
    ).toMatchObject({
      phrase: "Arbeitsmodus",
      steps: ["öffne das Terminal", "stopp die Musik"],
    });
  });

  it("hears that the person's phrase wins", () => {
    expect(teachingOf("화면 찍어라고 하면 스크린샷 앱 열어 그래도 이걸로")).toMatchObject({
      phrase: "화면 찍어",
      wins: true,
    });
    expect(teachingOf("when I say mute: open Music, use mine anyway")?.wins).toBe(true);
  });

  it("leaves a line that teaches nothing", () => {
    expect(teachingOf("터미널 열어")).toBeUndefined();
    expect(teachingOf("what did I say yesterday")).toBeUndefined();
  });
});

describe("each step", () => {
  it("is a routine, an agent's task, or a line for Eris", () => {
    expect(stepOf("아침 실행", known)).toEqual({ kind: "routine", id: "r-am", name: "아침" });
    expect(stepOf("run Morning", known)).toEqual({ kind: "routine", id: "r-en", name: "Morning" });
    expect(stepOf("codex에게 테스트 돌려 달라고 해", known)).toEqual({
      kind: "agent",
      source: "local",
      agent: "codex",
      name: "Codex",
      task: "테스트 돌려 달라고 해",
    });
    expect(stepOf("ask Writer to draft the notes", known)).toMatchObject({
      kind: "agent",
      source: "endue",
      agent: "ag-1",
      task: "draft the notes",
    });
    expect(stepOf("터미널 열어", known)).toEqual({ kind: "line", text: "터미널 열어" });
    expect(stepOf("nobody에게 일해", known)).toEqual({ kind: "line", text: "nobody에게 일해" });
  });

  it("may go on when it fails", () => {
    expect(stepOf("음악 꺼 실패해도 계속", known)).toEqual({
      kind: "line",
      text: "음악 꺼",
      goOn: true,
    });
    expect(stepOf("run Morning even if it fails", known)).toMatchObject({
      kind: "routine",
      goOn: true,
    });
  });

  it("reads back in words that read as the same step again", () => {
    for (const lang of ["ko", "en", "ja", "zh", "fr", "de"] as const)
      for (const step of [
        { kind: "routine", id: "r-en", name: "Morning" } as const,
        {
          kind: "agent",
          source: "local",
          agent: "codex",
          name: "Codex",
          task: "run the tests",
        } as const,
        { kind: "line", text: "open Terminal", goOn: true } as const,
      ])
        expect(stepOf(stepText(step, lang), known)).toEqual(step);
  });
});

describe("what is refused", () => {
  const teaching = (phrase: string, steps: string[]) => ({ phrase, steps, wins: false });
  it("no steps, more than sixteen, her own words, a phrase too long", () => {
    expect(refusalOf(teaching("작업 모드", []))).toBe("noSteps");
    expect(
      refusalOf(
        teaching(
          "작업 모드",
          Array.from({ length: 17 }, () => "a"),
        ),
      ),
    ).toBe("tooMany");
    expect(refusalOf(teaching("멈춰", ["a"]))).toBe("own");
    expect(refusalOf(teaching("yes", ["a"]))).toBe("own");
    expect(refusalOf(teaching("x".repeat(61), ["a"]))).toBe("long");
    expect(refusalOf(teaching("작업 모드", ["a"]))).toBeUndefined();
  });
});
