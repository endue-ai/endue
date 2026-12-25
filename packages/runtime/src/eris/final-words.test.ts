/**
 * How the recogniser's final words compare with the words that stood when a line closed (ADR
 * 0878): punctuation, case and spacing aside, in every language the ear hears.
 */
import { describe, expect, it } from "vitest";
import { finalOf, finalsOf, sameWords } from "./final-words";

describe("the final words and the words that stood", () => {
  it.each([
    ["open my mail", "Open my mail."],
    ["what time is it", "What time is it?"],
    ["내일 일정 알려줘", "내일 일정 알려줘."],
    ["내일 일정 알려 줘", "내일 일정 알려줘"],
    ["明日の予定を教えて", "明日の予定を教えて。"],
    ["明天的日程", "明天的日程？"],
    ["ouvre mes mails", "Ouvre mes mails !"],
    ["öffne meine mails", "Öffne meine Mails."],
    ["ＡＢＣ １２３", "abc 123"],
    ["  open   my  mail ", "open my mail"],
  ])("%j and %j say the same", (stood, final) => {
    expect(sameWords(stood, final)).toBe(true);
    expect(finalOf(stood, final)).toBe("same");
  });

  it.each([
    ["open my mail", "open my mails"],
    ["what time", "what time is it"],
    ["내일 일정 알려줘", "내일 일정 지워줘"],
    ["call mom", "call tom"],
    ["3시에 깨워줘", "4시에 깨워줘"],
    ["open my mail", ""],
    ["open my mail", "..."],
  ])("%j and %j do not", (stood, final) => {
    expect(sameWords(stood, final)).toBe(false);
    expect(finalOf(stood, final)).toBe("changed");
  });

  it("counts the runs whose final words came, and those that changed the line", () => {
    expect(finalsOf([])).toEqual({ lines: 0, changed: 0 });
    expect(finalsOf([{}, { final: "same" }, { final: "changed" }, { final: "same" }, {}])).toEqual({
      lines: 3,
      changed: 1,
    });
  });
});
