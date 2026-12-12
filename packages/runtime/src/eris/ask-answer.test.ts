// The person's answer to what Eris asks, read from a line in the desk's languages (ADR 0621).
import { describe, expect, it } from "vitest";
import { readAnswer, spokenNumber } from "./ask-answer";

const kind = (line: string, lang: Parameters<typeof readAnswer>[1] = "ko") =>
  readAnswer(line, lang)?.kind;

describe("reading an answer", () => {
  it("reads yes, no and later in the desk's six languages", () => {
    expect(kind("응")).toBe("yes");
    expect(kind("응, 보내")).toBe("yes");
    expect(kind("네")).toBe("yes");
    expect(kind("아니")).toBe("no");
    expect(kind("아니요.")).toBe("no");
    expect(kind("나중에")).toBe("later");
    expect(kind("yes", "en")).toBe("yes");
    expect(kind("Sure, go ahead", "en")).toBe("yes");
    expect(kind("no", "en")).toBe("no");
    expect(kind("later", "en")).toBe("later");
    expect(kind("not now", "en")).toBe("later");
    expect(kind("はい", "ja")).toBe("yes");
    expect(kind("いいえ", "ja")).toBe("no");
    expect(kind("好", "zh")).toBe("yes");
    expect(kind("不", "zh")).toBe("no");
    expect(kind("oui", "fr")).toBe("yes");
    expect(kind("non", "fr")).toBe("no");
    expect(kind("pas maintenant", "fr")).toBe("later");
    expect(kind("ja", "de")).toBe("yes");
    expect(kind("nein", "de")).toBe("no");
    expect(kind("nicht jetzt", "de")).toBe("later");
  });

  it("reads for this conversation and all of them in the six languages (JV-17b)", () => {
    expect(kind("이번 대화 동안은 계속")).toBe("conversation");
    expect(kind("응, 이번 대화 동안은 계속 해")).toBe("conversation");
    expect(kind("for this conversation", "en")).toBe("conversation");
    expect(kind("yes, for the rest of this conversation", "en")).toBe("conversation");
    expect(kind("この会話の間は", "ja")).toBe("conversation");
    expect(kind("这次对话都可以", "zh")).toBe("conversation");
    expect(kind("pour cette conversation", "fr")).toBe("conversation");
    expect(kind("für dieses Gespräch", "de")).toBe("conversation");
    expect(kind("다 해")).toBe("all");
    expect(kind("전부 허용")).toBe("all");
    expect(kind("all of them", "en")).toBe("all");
    expect(kind("yes to all", "en")).toBe("all");
    expect(kind("全部", "ja")).toBe("all");
    expect(kind("全部可以", "zh")).toBe("all");
    expect(kind("tout", "fr")).toBe("all");
    expect(kind("alle", "de")).toBe("all");
    // Stopping everything is no yes to everything.
    expect(kind("전부 멈춰")).toBeUndefined();
    expect(kind("stop all", "en")).not.toBe("all");
  });

  it("a cut-in word is no answer", () => {
    expect(kind("잠깐")).toBeUndefined();
    expect(kind("wait", "en")).toBeUndefined();
    expect(kind("ちょっと待って", "ja")).toBeUndefined();
    expect(kind("等一下", "zh")).toBeUndefined();
    expect(kind("attends", "fr")).toBeUndefined();
    expect(kind("warte", "de")).toBeUndefined();
  });

  it("a no that says more carries its line on; a yes that says more is asked again", () => {
    expect(readAnswer("아니, 제목만 바꿔서 보내", "ko")).toEqual({
      kind: "no",
      line: "아니, 제목만 바꿔서 보내",
    });
    expect(readAnswer("제목만 바꿔서 보내", "ko")).toEqual({
      kind: "no",
      line: "제목만 바꿔서 보내",
    });
    expect(kind("yes but change the subject first", "en")).toBe("unclear");
  });

  it("reads an unclear answer, and leaves a line about something else", () => {
    expect(kind("음")).toBe("unclear");
    expect(kind("글쎄")).toBe("unclear");
    expect(kind("응 아니")).toBe("unclear");
    expect(kind("hmm", "en")).toBe("unclear");
    expect(kind("내일 서울 날씨 어때")).toBeUndefined();
    expect(kind("what is on my calendar tomorrow afternoon", "en")).toBeUndefined();
  });

  it("reads the number said or typed", () => {
    expect(readAnswer("42", "ko")).toEqual({ kind: "number", n: 42 });
    expect(readAnswer("４２", "ja")).toEqual({ kind: "number", n: 42 });
    expect(readAnswer("사십이", "ko")).toEqual({ kind: "number", n: 42 });
    expect(readAnswer("forty-two", "en")).toEqual({ kind: "number", n: 42 });
    expect(readAnswer("四十二", "zh")).toEqual({ kind: "number", n: 42 });
    expect(readAnswer("42 보내", "ko")).toEqual({ kind: "number", n: 42 });
    // One digit is no code: "네" stays a yes, not four.
    expect(spokenNumber("네", "ko")).toBeUndefined();
    expect(spokenNumber("sixty", "en")).toBe(60);
  });
});
