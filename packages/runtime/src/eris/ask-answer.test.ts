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

  it("reads a change, which carries the line", () => {
    expect(readAnswer("제목만 바꿔서 보내", "ko")).toEqual({
      kind: "change",
      line: "제목만 바꿔서 보내",
    });
    expect(kind("아니, 제목만 바꿔서 보내")).toBe("change");
    expect(kind("yes but change the subject first", "en")).toBe("change");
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
