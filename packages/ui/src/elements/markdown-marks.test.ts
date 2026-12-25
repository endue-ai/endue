import { describe, expect, it } from "vitest";
import { type MarkdownLine, markdownMarks } from "./markdown-marks";

/** The marks of a line as the words they cover: `mark:** strong:a mark:**`. */
function said(line: string, answer: MarkdownLine = markdownMarks(line)): string {
  const marks = answer.marks.toSorted((a, b) => a.from - b.from || b.to - a.to);
  return marks.map(({ from, to, kind }) => `${kind}:${line.slice(from, to)}`).join(" ");
}

describe("the marks of a line of Markdown", () => {
  it.each([
    ["a **b** c", "mark:** strong:b mark:**"],
    ["*a **b***", "mark:* em:a **b** mark:** strong:b mark:** mark:*"],
    ["~~a~~ \\* `b`", "mark:~~ strike:a mark:~~ mark:\\ mark:` code:b mark:`"],
    ["[a](https://b.c 'd')", "mark:[ link:a mark:]( address:https://b.c mark: 'd')"],
    ["![그림](<a b.png>)", "mark:![ mark:](< address:a b.png mark:>)"],
    ["<https://b.c>", "mark:< link:https://b.c mark:>"],
    ["# Head *a* ##", "mark:# mark:* em:a mark:* mark: ##"],
    ["# C#", "mark:#"],
    ["- a **b**", "mark:-  mark:** strong:b mark:**"],
    ["  12. [x] done", "mark:12.  mark:[x]"],
    ["- [ ]", "mark:-  mark:[ ]"],
    ["> - > a", "mark:>  mark:-  mark:> "],
    ["---", "mark:---"],
    ["> ***", "mark:>  mark:***"],
    ["=====", "mark:====="],
    ["| :-- | --: |", "mark:| :-- | --: |"],
    ["- | -", "mark:- | -"],
    ["snake_case_name, 3~5, a | b", ""],
    ["-not a list #nor this", ""],
    ["", ""],
  ])("%s", (line, expected) => expect(said(line)).toBe(expected));

  it("says which lines are headings and which are code", () => {
    const lines = ["# a", "```js", "# not a heading **b**", "````", "a", "~~~", "```", "~~~", "b"];
    let fence = "";
    const kinds = lines.map((line) => {
      const answer = markdownMarks(line, fence);
      fence = answer.fence;
      return `${answer.kind}${answer.marks.length}`;
    });
    expect(kinds).toEqual([
      "heading1",
      "code1",
      "code0",
      "code1",
      "text0",
      "code1",
      "code0",
      "code1",
      "text0",
    ]);
  });

  it("ends the code of a quote with the quote", () => {
    const first = markdownMarks("> ```");
    expect(first).toMatchObject({ kind: "code", fence: ">```" });
    expect(markdownMarks("> a", first.fence)).toMatchObject({ kind: "code", fence: ">```" });
    expect(markdownMarks("> ```", first.fence)).toMatchObject({ kind: "code", fence: "" });
    expect(markdownMarks("**a**", first.fence)).toMatchObject({ kind: "text", fence: "" });
  });

  it("opens code in a list item, and not in a line of code spans", () => {
    expect(markdownMarks("- ```js").fence).toBe("```");
    expect(markdownMarks("      ~~~~").fence).toBe("~~~~");
    expect(markdownMarks("```a``` b")).toMatchObject({ kind: "text", fence: "" });
  });

  it("stays inside the line for any text", () => {
    const pieces = ["*", "_", "`", "[a](b)", "> ", "- ", "| ", "# ", "\\", "~~", "가", "<", "!["];
    for (let seed = 0; seed < 2000; seed += 1) {
      let left = seed * 7919 + 13;
      let line = "";
      for (let at = 0; at < 9; at += 1) {
        line += pieces[left % pieces.length];
        left = Math.floor(left / 3) + seed;
      }
      for (const { from, to } of markdownMarks(line).marks) {
        expect(from, line).toBeLessThan(to);
        expect(to, line).toBeLessThanOrEqual(line.length);
      }
    }
  });
});
