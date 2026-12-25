// A part written inside her words (ADR 0891): how her words are split from the parts' fences, and
// how a fence still open is read as far as it has come.
import { describe, expect, it } from "vitest";
import { repairs, splitSaid, withoutParts } from "./inline";

const first = (text: string) => repairs(text).next().value;
const all = (text: string) => [...repairs(text)];

describe("her words and the parts among them", () => {
  it("splits what she says from a fence named part, in order", () => {
    const said = [
      "토요일에 비가 가장 많이 옵니다.",
      "",
      "```part",
      '{"type":"chart","entries":[{"title":"월","value":3}]}',
      "```",
      "",
      "우산을 챙기세요.",
    ].join("\n");
    expect(splitSaid(said)).toEqual([
      { words: "토요일에 비가 가장 많이 옵니다.\n" },
      { part: '{"type":"chart","entries":[{"title":"월","value":3}]}', open: false },
      { words: "\n우산을 챙기세요." },
    ]);
    expect(withoutParts(said)).toBe("토요일에 비가 가장 많이 옵니다.\n\n\n\n우산을 챙기세요.");
  });

  it("a fence not yet closed is open, and one not yet named is held back from her words", () => {
    expect(splitSaid('답입니다.\n```part\n{"type":"stat","label":"달걀"')).toEqual([
      { words: "답입니다." },
      { part: '{"type":"stat","label":"달걀"', open: true },
    ]);
    for (const tail of ["`", "``", "```", "```p", "```par", "~~~pa", " ```part"])
      expect(splitSaid(`답입니다.\n${tail}`), tail).toEqual(
        tail.trim().toLowerCase().endsWith("part")
          ? [{ words: "답입니다." }, { part: "", open: true }]
          : [{ words: "답입니다." }],
      );
    // A line that is not the start of a fence stays her words.
    expect(splitSaid("답입니다.\n`코드`")).toEqual([{ words: "답입니다.\n`코드`" }]);
  });

  it("another fence is her words, a part's name inside it too; several parts keep their order", () => {
    const code = "이렇게 씁니다.\n```md\n```part\n{}\n```\n끝.";
    expect(splitSaid(code)).toEqual([{ words: "이렇게 씁니다.\n```md\n```part\n{}\n```\n끝." }]);
    const two = '```part\n{"a":1}\n```\n~~~PART\n[{"b":2}]\n~~~';
    expect(splitSaid(two)).toEqual([
      { part: '{"a":1}', open: false },
      { part: '[{"b":2}]', open: false },
    ]);
    expect(splitSaid("")).toEqual([]);
    expect(splitSaid("\n\n  \n")).toEqual([]);
    expect(withoutParts(two)).toBe("");
  });
});

describe("a JSON text cut anywhere", () => {
  it("is itself when it is whole, and nothing when it is empty", () => {
    expect(all('{"type":"lead","text":"네."}')).toEqual([{ type: "lead", text: "네." }]);
    expect(all("")).toEqual([]);
    expect(all("   ")).toEqual([]);
  });

  it("keeps a word half said, without a lone backslash at its end", () => {
    expect(first('{"type":"lead","text":"매달 50')).toEqual({ type: "lead", text: "매달 50" });
    expect(first('{"type":"lead","text":"줄\\')).toEqual({ type: "lead", text: "줄" });
    expect(first('{"type":"lead","text":"따옴표 \\"안')).toEqual({
      type: "lead",
      text: '따옴표 "안',
    });
  });

  it("leaves out a number half written and a name with no value yet", () => {
    expect(first('{"type":"stat","label":"달걀","value":12')).toEqual({
      type: "stat",
      label: "달걀",
    });
    expect(first('{"type":"stat","label":"달걀","val')).toEqual({ type: "stat", label: "달걀" });
    expect(first('{"type":"stat","label":"달걀","value":')).toEqual({
      type: "stat",
      label: "달걀",
    });
    expect(first('{"type":"stat","label":"달걀",')).toEqual({ type: "stat", label: "달걀" });
    expect(first('{"type":"stat","done":tru')).toEqual({ type: "stat" });
  });

  it("gives the most of a list first, then less: each entry whole before the one still coming", () => {
    const text = '{"type":"chart","entries":[{"title":"월","value":3},{"title":"화","val';
    const [most, ...less] = all(text);
    expect(most).toEqual({
      type: "chart",
      entries: [{ title: "월", value: 3 }, { title: "화" }],
    });
    expect(less).toContainEqual({ type: "chart", entries: [{ title: "월", value: 3 }] });
    expect(less.at(-1)).toEqual({});
  });

  it("reads a list of parts as far as it has come, and nothing from what is no JSON", () => {
    expect(first('[{"type":"lead","text":"하나"},{"type":"te')).toEqual([
      { type: "lead", text: "하나" },
      { type: "te" },
    ]);
    expect(all("그냥 말입니다")).toEqual([]);
    expect(all("}{")).toEqual([]);
    expect(first("[")).toEqual([]);
  });

  it("tries a bounded number of places in a long text", () => {
    const long = `[${Array.from({ length: 400 }, (_, i) => `{"n":${i}}`).join(",")},{"n":`;
    const values = all(long);
    expect(values.length).toBeLessThanOrEqual(49);
    expect((values[0] as unknown[]).length).toBe(401);
  });
});
