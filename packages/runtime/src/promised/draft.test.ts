/** What the brain drafts is read by rules of the desk's own (ADR 0951), and the prompt keeps to its size. */
import { describe, expect, it } from "vitest";
import type { CallPromise } from "../subtitles/promises";
import { type DraftContext, draftOf, draftPrompt, MAX_COLS, MAX_ROWS } from "./draft";

const context: DraftContext = {
  from: "Mina Park",
  to: ["Sarah"],
  lines: ["Sarah: 견적을 보내 주세요", "(me) 오늘 보낼게요"],
  related: [],
  lang: "Korean",
  theirs: "English",
  columns: ["항목", "수량"],
  today: "2026-12-24T14:24 (Thursday)",
};
const promise: CallPromise = { kind: "sheet", what: "40석 견적서", by: "오늘까지" };
const sheet = {
  title: "t",
  label: "l",
  noun: "n",
  subject: "s",
  body: "b",
  columns: ["항목", "금액"],
};

describe("a draft", () => {
  it("is rows as long as its heading, without empty ones, at most what a sheet shows", () => {
    const rows = [
      ["a", "1", "too many"],
      ["b"],
      ["", " "],
      "no row",
      ...Array(50).fill(["x", "2"]),
    ];
    const draft = draftOf({ ...sheet, rows }, "sheet");
    expect(draft?.rows.slice(0, 3)).toEqual([
      ["a", "1"],
      ["b", ""],
      ["x", "2"],
    ]);
    expect(draft?.rows.length).toBeLessThanOrEqual(MAX_ROWS);
    const wide = { ...sheet, columns: Array(20).fill("c"), rows: [Array(20).fill("v")] };
    expect(draftOf(wide, "sheet")?.rows[0]).toHaveLength(MAX_COLS);
  });

  it.each([
    [undefined, "sheet"],
    [{}, "sheet"],
    [{ ...sheet, rows: [] }, "sheet"],
    [{ ...sheet, rows: "1,2" }, "sheet"],
    [{ ...sheet, columns: undefined, rows: [["a"]] }, "sheet"],
    [{ ...sheet, text: "  " }, "document"],
    [{ ...sheet, body: "" }, "message"],
  ] as const)("is none where the answer holds nothing to send: %j", (value, kind) => {
    expect(draftOf(value, kind)).toBeUndefined();
  });

  it("takes a message by its body alone, and names what is missing", () => {
    const draft = draftOf({ ...sheet, missing: ["단가", "", 3, "납기\n일"] }, "message");
    expect(draft?.body).toBe("b");
    expect(draft?.missing).toEqual(["단가", "납기 일"]);
  });
});

describe("the prompt of a draft", () => {
  it("says what was promised, to whom and in which languages, and never to make up a price", () => {
    const prompt = draftPrompt(promise, context, 32_000);
    expect(prompt).toContain("40석 견적서 (오늘까지)");
    expect(prompt).toContain("It goes to Sarah.");
    expect(prompt).toContain("(me) 오늘 보낼게요");
    expect(prompt).toContain("Never make one up");
    expect(prompt).toContain("in English");
    expect(prompt).toContain("No earlier file was found.");
  });

  it("fits what the brain takes, however long the earlier files are", () => {
    const related = [1, 2, 3].map((n) => ({ name: `${n}.xlsx`, text: "가".repeat(20_000) }));
    const prompt = draftPrompt(promise, { ...context, related }, 32_000);
    expect(prompt.length).toBeLessThanOrEqual(32_000);
    expect(prompt).toContain('Earlier file "1.xlsx"');
  });
});
