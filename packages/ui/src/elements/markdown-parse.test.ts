import { describe, expect, it } from "vitest";
import type { Inline } from "./markdown-inline";
import { type Block, type Item, parseBlocks } from "./markdown-parse";

const words = (inlines: Inline[]): string =>
  inlines
    .map((one) => ("children" in one ? words(one.children) : "text" in one ? one.text : one.alt))
    .join("");
const item = ({ done, children, blocks }: Item): string =>
  (done === undefined ? "" : done ? "[x] " : "[ ] ") +
  [words(children), ...blocks.map(short)].join("|");

/** A block in a few letters: `ul(a, b|ul(c))` is a list with a list under its second item. */
function short(block: Block): string {
  switch (block.kind) {
    case "heading":
      return `h${block.level}(${words(block.children)})`;
    case "paragraph":
      return `p(${words(block.children)})`;
    case "code":
      return `code(${block.text.replaceAll("\n", "/")})`;
    case "quote":
      return `quote(${block.blocks.map(short).join(" ")})`;
    case "rule":
      return "rule";
    case "table":
      return `table(${block.align.map((one) => one || "-").join(",")}: ${[block.head, ...block.rows]
        .map((row) => row.map(words).join(","))
        .join(" / ")})`;
    case "list":
      return `${block.ordered ? `ol${block.start}` : "ul"}(${block.items.map(item).join(", ")})`;
  }
}
const shape = (...lines: string[]) => parseBlocks(lines.join("\n")).map(short).join(" ");

describe("the blocks of Markdown", () => {
  it.each([
    [
      ["# One", "## Two ##", "### C#", "####### Seven", "#태그", "#"],
      "h1(One) h2(Two) h3(C#) p(####### Seven #태그 #)",
    ],
    [["Title", "=====", "Sub", "---", "Signed", "--", "me"], "h1(Title) h2(Sub) p(Signed -- me)"],
    [["a", "", "---", "* * *", "___", "- - -"], "p(a) rule rule rule rule"],
    [["a", "b", "", "c"], "p(a b) p(c)"],
    [[], ""],
    [["", "  ", "\t"], ""],
  ])("headings, rules and paragraphs %#", (lines, expected) =>
    expect(shape(...lines)).toBe(expected),
  );

  it.each([
    [["- a", "- b"], "ul(a, b)"],
    [["- a", "", "- b", "", "", "- c"], "ul(a, b, c)"],
    [["1. a", "", "2. b"], "ol1(a, b)"],
    [["3. c", "4) d"], "ol3(c, d)"],
    [["0. a"], "ol0(a)"],
    [["- a", "  - b", "    - c", "  - d", "- e"], "ul(a|ul(b|ul(c), d), e)"],
    [["- a", "    - b", "      - c", "  - d"], "ul(a|ul(b|ul(c), d))"],
    [["- a", "\t- b", "\t\t- c"], "ul(a|ul(b|ul(c)))"],
    [["1. a", "  - b", "2. c"], "ol1(a|ul(b), c)"],
    [["  - a", "- b"], "ul(a, b)"],
    [["- a", "1. b"], "ul(a) ol1(b)"],
    [["- a", "  goes on", "- b", "not in it"], "ul(a goes on, b) p(not in it)"],
    [["- a", "", "  its own", "", "after"], "ul(a|p(its own)) p(after)"],
    [["- a", "  ```", "  x", "", "    y", "  ```", "- b"], "ul(a|code(x//  y), b)"],
    [["- ```js", "  x", "  ```"], "ul(|code(x))"],
    [["- a", "* * *", "- b"], "ul(a) rule ul(b)"],
    [["-not a list", "1.nor this"], "p(-not a list 1.nor this)"],
    [["- ", "- b"], "ul(, b)"],
    [["text", "- a"], "p(text) ul(a)"],
  ])("lists %#", (lines, expected) => expect(shape(...lines)).toBe(expected));

  it.each([
    [["- [ ] buy milk", "- [x] pay", "- [X] call"], "ul([ ] buy milk, [x] pay, [x] call)"],
    [["1. [x] a", "   - [ ] b"], "ol1([x] a|ul([ ] b))"],
    [["- [ ]", "- [ ] "], "ul([ ] , [ ] )"],
    [["- [y] a", "- [ ]a", "[ ] b"], "ul([y] a, [ ]a) p([ ] b)"],
    [["- [x](https://a.b)"], "ul(x)"],
  ])("tasks %#", (lines, expected) => expect(shape(...lines)).toBe(expected));

  it.each([
    [["| a | b |", "|---|---|", "| 1 | 2 |"], "table(-,-: a,b / 1,2)"],
    [["a | b", "- | -", "1 | 2", "after"], "table(-,-: a,b / 1,2) p(after)"],
    [["|l|c|r|n|", "|:-|:-:|--:|---|"], "table(left,center,right,-: l,c,r,n)"],
    [["| a \\| b | `c \\| d` |", "|--|--|", "| \\| | |"], "table(-,-: a | b,c | d / |,)"],
    [["| a | b |", "|--|--|", "| 1 |", "| 1 | 2 | 3 |"], "table(-,-: a,b / 1 / 1,2)"],
    [["| a | b |", "|---|", "| 1 | 2 |"], "p(| a | b | |---| | 1 | 2 |)"],
    [
      ["words", "| 품목 | 값 |", "| --- | ---: |", "| 사과 | 1,000원 |", "", "끝"],
      "p(words) table(-,right: 품목,값 / 사과,1,000원) p(끝)",
    ],
    [["| a |", "| - |", "# h"], "table(-: a) h1(h)"],
    [["a \\| b", "---"], "h2(a | b)"],
    [["- a | b", "  --|--", "  1 | 2"], "ul(|table(-,-: a,b / 1,2))"],
    [["> a | b", "> --|--", "> 1 | 2"], "quote(table(-,-: a,b / 1,2))"],
    [["a | b"], "p(a | b)"],
    [["|", "-"], "p(| -)"],
  ])("tables %#", (lines, expected) => expect(shape(...lines)).toBe(expected));

  it.each([
    [["```", "a", "```", "b"], "code(a) p(b)"],
    [["````", "```", "a", "```", "````"], "code(```/a/```)"],
    [["~~~", "a", "```", "~~~~"], "code(a/```)"],
    [["```js", "never closed", "", "# x"], "code(never closed//# x)"],
    [["```x``` is code", "b"], "p(x is code b)"],
    [["  ```", "    a", "  b", "c", "  ```"], "code(  a/b/c)"],
    [["```", "``` not the end", "```"], "code(``` not the end)"],
    [["> a", "> > b", ">", "> c", "d"], "quote(p(a) quote(p(b)) p(c)) p(d)"],
    [["> ```", "> a", "b"], "quote(code(a)) p(b)"],
  ])("code and quotes %#", (lines, expected) => expect(shape(...lines)).toBe(expected));

  it.each([
    [["---", "title: 회의", "tags: [a]", "---", "# h"], "code(title: 회의/tags: [a]) h1(h)"],
    [["---", "제목: 회의", "...", "a"], "code(제목: 회의) p(a)"],
    [["---", "title: never closed", "# h"], "rule p(title: never closed) h1(h)"],
    [["---", "Just words", "---"], "rule h2(Just words)"],
    [["", "---", "title: a", "---"], "rule h2(title: a)"],
    [["\uFEFF---", "a: b", "---"], "code(a: b)"],
  ])("front matter %#", (lines, expected) => expect(shape(...lines)).toBe(expected));

  it("reads a Windows file's lines", () => {
    expect(parseBlocks("- a\r\n- b\r\n\r\n| c |\r\n| - |\r\n").map(short).join(" ")).toBe(
      "ul(a, b) table(-: c)",
    );
  });

  it.each([
    ["> ", "x"],
    ["  ", "- x\n"],
    ["- ", "x"],
    ["```\n", "x"],
    ["a | b\n", "- | -"],
    ["- a\n\n", "b"],
    ["| - ", "\n|a"],
    ["*a\n", ""],
  ])("a great many of %j end soon", (piece, end) => {
    const source = piece.repeat(Math.ceil(200_000 / piece.length)) + end;
    const started = performance.now();
    const blocks = parseBlocks(source);
    expect(performance.now() - started).toBeLessThan(2000);
    // Deep in lists or quotes the rest is text: what draws them nests as deep.
    expect(blocks.map(short).join("").length).toBeGreaterThan(0);
  });

  it("nests lists eight deep, and keeps what is deeper as words", () => {
    const lines = Array.from({ length: 12 }, (_, depth) => `${"  ".repeat(depth)}- ${depth}`);
    const [list] = parseBlocks(lines.join("\n"));
    const text = short(list as Block);
    expect(text.match(/ul\(/g)).toHaveLength(8);
    expect(text).toContain("- 11");
  });
});
