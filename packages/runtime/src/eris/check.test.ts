/**
 * Acceptance tests of #1323 (JV-26): the parts the brain gives desk.eris.check are made safe, a
 * later check of a part replaces the earlier one, a gap is a part fixed or missing, and the answer
 * tells the brain what to say: name each missing part plainly, never "done".
 */
import { describe, expect, it } from "vitest";
import { answerOf, CHECK_SETTINGS, checksOn, gapIn, MAX_PARTS, mergeParts, partsOf } from "./check";

describe("the parts of a check", () => {
  it("keeps known states, cuts the words and drops what is not a part", () => {
    const parts = partsOf({
      parts: [
        { part: "  제목 바꾸기 ", state: "met", evidence: "endue.mail.edit: subject" },
        { part: "첨부", state: "missing" },
        { part: "", state: "met" },
        { part: "서명", state: "maybe" },
        { part: "x".repeat(300), state: "fixed", evidence: 7 },
      ],
    });
    expect(parts).toEqual([
      { part: "제목 바꾸기", state: "met", evidence: "endue.mail.edit: subject" },
      { part: "첨부", state: "missing" },
      { part: "x".repeat(200), state: "fixed" },
    ]);
    expect(partsOf({})).toEqual([]);
    expect(partsOf(null)).toEqual([]);
    const many = Array.from({ length: 20 }, (_, n) => ({ part: `p${n}`, state: "met" }));
    expect(partsOf({ parts: many })).toHaveLength(MAX_PARTS);
  });

  it("a later check of a part replaces the earlier one, by its words", () => {
    const first = partsOf({
      parts: [
        { part: "장보기에 우유", state: "met" },
        { part: "할 일에 세탁소", state: "missing" },
      ],
    });
    const second = partsOf({ parts: [{ part: "할 일에  세탁소", state: "fixed" }] });
    expect(mergeParts(first, second)).toEqual([
      { part: "장보기에 우유", state: "met" },
      { part: "할 일에  세탁소", state: "fixed" },
    ]);
  });

  it("a gap is a part fixed or still missing", () => {
    expect(gapIn([{ part: "a", state: "met" }])).toBe(false);
    expect(
      gapIn([
        { part: "a", state: "met" },
        { part: "b", state: "fixed" },
      ]),
    ).toBe(true);
    expect(gapIn([{ part: "a", state: "missing" }])).toBe(true);
    expect(gapIn([])).toBe(false);
  });
});

describe("what the check answers", () => {
  it("names the missing parts and says never to call the task done", () => {
    const answer = answerOf([
      { part: "제목", state: "met" },
      { part: "첨부", state: "missing" },
    ]);
    expect(answer.parts).toBe(2);
    expect(answer.missing).toEqual(["첨부"]);
    expect(answer.say).toContain("never that the task is done");
    expect(answer.say).toContain("one short sentence on what you checked");
  });

  it("with every part met, asks for one short sentence on what was checked", () => {
    const answer = answerOf([{ part: "제목", state: "met" }]);
    expect(answer.missing).toEqual([]);
    expect(answer.say).toMatch(/^Every part is met/);
    expect(answerOf([]).say).toContain("call it again");
  });
});

describe("the switch", () => {
  it("is on unless the person turned it off", () => {
    expect(CHECK_SETTINGS["desk.eris.check"]?.default).toBe(true);
    const read = (v: unknown) => ({ get: <T>() => v as T });
    expect(checksOn(read(undefined))).toBe(true);
    expect(checksOn(read(false))).toBe(false);
  });
});
