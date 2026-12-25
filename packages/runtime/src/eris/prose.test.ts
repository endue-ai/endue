// @vitest-environment jsdom
// Her answers and agents' replies keep their shape (issue 161 finding 6, ADR 0796): one reader for
// every place that shows them, text nodes only.
import { describe, expect, it } from "vitest";
import { prose, proseLine } from "./prose";

const html = (text: string) =>
  prose(document, text)
    .map((b) => b.outerHTML)
    .join("");

describe("prose", () => {
  it("keeps paragraphs and their lines, in Korean as in English", () => {
    expect(
      html("이 컴퓨터에서 제가 할 수 있는 일이에요.\n지금 할 수 있는 일: 듣고 말하기\n\nDone."),
    ).toBe(
      "<p>이 컴퓨터에서 제가 할 수 있는 일이에요.<br>지금 할 수 있는 일: 듣고 말하기</p><p>Done.</p>",
    );
    expect(html("  \n\n ")).toBe("");
    expect(html("one\r\ntwo")).toBe("<p>one<br>two</p>");
  });

  it("reads headings as strong lines, on their own even without a blank line", () => {
    expect(html("## 원인\n토큰을 **초**로 비교했어요.")).toBe(
      "<p><strong>원인</strong></p><p>토큰을 <strong>초</strong>로 비교했어요.</p>",
    );
    expect(html("### Closing hashes ###")).toBe("<p><strong>Closing hashes</strong></p>");
    expect(html("#hashtag stays")).toBe("<p>#hashtag stays</p>");
  });

  it("makes lists of items, ordered from where they start, nested by indent", () => {
    expect(html("- a\n- b\n  - b1\n  - b2\n- c")).toBe(
      "<ul><li>a</li><li>b<ul><li>b1</li><li>b2</li></ul></li><li>c</li></ul>",
    );
    expect(html("3. third\n4. fourth")).toBe('<ol start="3"><li>third</li><li>fourth</li></ol>');
    expect(html("1) one\n2) two")).toBe("<ol><li>one</li><li>two</li></ol>");
    // An ordered list under a bullet, and a bullet list after an ordered one at the same depth.
    expect(html("- a\n    1. a1\n1. b")).toBe(
      "<ul><li>a<ol><li>a1</li></ol></li></ul><ol><li>b</li></ol>",
    );
  });

  it("keeps a loose list together and ends it at a paragraph", () => {
    expect(html("- a\n\n- b\n\nAfter.")).toBe("<ul><li>a</li><li>b</li></ul><p>After.</p>");
    expect(html("- a\n  more of a\n- b")).toBe("<ul><li>a<br>more of a</li><li>b</li></ul>");
    expect(html("Lead:\n- a")).toBe("<p>Lead:</p><ul><li>a</li></ul>");
    expect(html("- a\n## Next")).toBe("<ul><li>a</li></ul><p><strong>Next</strong></p>");
  });

  it("shows task items as boxes", () => {
    expect(html("- [ ] todo\n- [x] done\n- [X] also")).toBe(
      "<ul><li>☐ todo</li><li>☑ done</li><li>☑ also</li></ul>",
    );
  });

  it("keeps fenced code as written, closed or not", () => {
    expect(html("```ts\nconst a = 1;\n  **not bold**\n```")).toBe(
      '<pre class="desk-code"><code>const a = 1;\n  **not bold**</code></pre>',
    );
    expect(html("Run:\n~~~\nC:\\Users\\*\n")).toBe(
      '<p>Run:</p><pre class="desk-code"><code>C:\\Users\\*</code></pre>',
    );
  });

  it("makes a pipe table, aligned as its divider says, with every row as wide as its head", () => {
    const table = prose(
      document,
      "| 에이전트 | 상태 | 버전 |\n|:---|:---:|---:|\n| Codex | 준비됨 | 0.47 |\n| Claude Code | `missing` |\n| a \\| b | x | y | extra |",
    )[0];
    expect(table?.tagName).toBe("TABLE");
    const rows = [...(table?.querySelectorAll("tr") ?? [])].map((tr) =>
      [...tr.children].map((c) => c.textContent),
    );
    expect(rows).toEqual([
      ["에이전트", "상태", "버전"],
      ["Codex", "준비됨", "0.47"],
      ["Claude Code", "missing", ""],
      ["a | b", "x", "y"],
    ]);
    const aligned = [...(table?.querySelectorAll("th") ?? [])].map((c) =>
      c.getAttribute("data-align"),
    );
    expect(aligned).toEqual([null, "center", "end"]);
    expect(table?.querySelector("code")?.textContent).toBe("missing");
  });

  it("leaves a pipe without a divider as text", () => {
    expect(html("a | b\nc | d")).toBe("<p>a | b<br>c | d</p>");
  });

  it("quotes, rules and their own blocks", () => {
    expect(html("> **Note**\n> - one\n\n---\n\nEnd")).toBe(
      "<blockquote><p><strong>Note</strong></p><ul><li>one</li></ul></blockquote><hr><p>End</p>",
    );
    expect(html("***")).toBe("<hr>");
    // A list item, not a rule, though it starts with a dash.
    expect(html("- -1 degree")).toBe("<ul><li>-1 degree</li></ul>");
  });

  it("reads inline marks, leaving arithmetic, snake case and escapes as written", () => {
    expect(html("**`a.ts`** and *really* ~~gone~~")).toBe(
      "<p><strong><code>a.ts</code></strong> and <em>really</em> <del>gone</del></p>",
    );
    expect(html("2 * 3 * 4 = 24, my_var_name")).toBe("<p>2 * 3 * 4 = 24, my_var_name</p>");
    expect(html("\\*not em\\* and `a\\*b`")).toBe("<p>*not em* and <code>a\\*b</code></p>");
    expect(html("**unclosed bold")).toBe("<p>**unclosed bold</p>");
  });

  it("reads a link as its words and never makes markup", () => {
    expect(html("See [the **PR**](https://example.com/a_(b)) or <https://endue.ai>.")).toBe(
      "<p>See the <strong>PR</strong> or https://endue.ai.</p>",
    );
    expect(html("<img src=x onerror=alert(1)><script>x</script>")).toBe(
      "<p>&lt;img src=x onerror=alert(1)&gt;&lt;script&gt;x&lt;/script&gt;</p>",
    );
    expect(document.querySelectorAll("img, script, a")).toHaveLength(0);
  });

  it("handles an overlong answer without losing any of it", () => {
    const long = Array.from({ length: 500 }, (_, i) => `- 항목 ${i}`).join("\n");
    const items = prose(document, long)[0]?.querySelectorAll("li");
    expect(items).toHaveLength(500);
  });
});

describe("proseLine", () => {
  it("reads blocks, items and cells as one run of words, marks taken off", () => {
    expect(
      proseLine(document, "## Plan\n\n- **one**\n- `two`\n\n| a | b |\n|---|---|\n| 1 | 2 |"),
    ).toBe("Plan one two a b 1 2");
    expect(proseLine(document, "")).toBe("");
  });
});
