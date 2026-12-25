// @vitest-environment jsdom
// A Markdown note's look in the editor: what the marks say stands out, the marks themselves stay, and
// code that began far above a line is still code there.
import { describe, expect, it, vi } from "vitest";
import { createFences } from "../ui/markdown-look.js";
import { EditorState } from "../ui/vendor/editor/editor-component.mjs";
import { openEditor } from "./page";

const shown = (root: HTMLElement, kind: string) =>
  [...root.querySelectorAll(`.md-${kind}`)].map((el) => el.textContent);
const docOf = (text: string) => EditorState.create({ doc: text }).doc;

describe("a Markdown note", () => {
  it("shows its headings, emphasis, code and links as what they are, with every mark there", () => {
    const text =
      "# 제목 **둘**\n**굵게** *기울임* ~~지움~~ `a*b`\n[이름](https://endue.ai) ![그림](a.png)\n- [ ] 할 일";
    const { content } = openEditor(text, { markdown: true });
    expect(shown(content, "heading")).toEqual(["# 제목 **둘**"]);
    expect(shown(content, "strong")).toEqual(["둘", "굵게"]);
    expect(shown(content, "em")).toEqual(["기울임"]);
    expect(shown(content, "strike")).toEqual(["지움"]);
    expect(shown(content, "code")).toEqual(["a*b"]);
    expect(shown(content, "link")).toEqual(["이름"]);
    expect(shown(content, "address")).toEqual(["https://endue.ai", "a.png"]);
    expect(shown(content, "mark")).toContain("- ");
    expect([...content.querySelectorAll(".cm-line")].map((l) => l.textContent)).toEqual(
      text.split("\n"),
    );
  });

  it("follows what is typed: code opened over a line makes it code, and closing it ends that", () => {
    const { view, field, content } = openEditor("\n**a**\n", { markdown: true });
    expect(shown(content, "strong")).toEqual(["a"]);
    view.insert("```");
    expect(field.value).toBe("```\n**a**\n");
    expect(shown(content, "strong")).toEqual([]);
    expect(shown(content, "fenced")).toHaveLength(3);
    field.setSelectionRange(3, 3);
    view.select();
    view.insert("\n```");
    expect(shown(content, "strong")).toEqual(["a"]);
  });

  it("is plain text where the file is not Markdown", () => {
    const { content } = openEditor("# a **b**", { markdown: false });
    expect(content.querySelectorAll("[class*=md-]")).toHaveLength(0);
  });

  it("leaves a line too long to read as it is", () => {
    const { content } = openEditor(`**b**\n${"**a** ".repeat(4000)}`, { markdown: true });
    expect(shown(content, "strong")).toEqual(["b"]);
  });
});

describe("the code a line stands in", () => {
  /** What the line's own walk from the top says. */
  const slow = (text: string, line: number) => createFences().before(docOf(text), line);

  it("is known from any line, near the top or far from it", () => {
    const lines = Array.from({ length: 1200 }, (_, i) => `line ${i}`);
    lines[300] = "```js";
    lines[700] = "```";
    lines[900] = "> ~~~";
    lines[901] = "> in";
    const doc = docOf(lines.join("\n"));
    const fences = createFences();
    // Line numbers begin at 1: line 301 opens it, and 302 is the first inside.
    const open = [1, 301, 302, 513, 701, 702, 901, 902, 903, 904, 1200].map((line) =>
      fences.before(doc, line),
    );
    expect(open).toEqual(["", "", "```", "```", "```", "", "", ">~~~", ">~~~", "", ""]);
  });

  it("is worked out again below an edit, and kept above it", () => {
    const lines = Array.from({ length: 2000 }, (_, i) => `line ${i}`);
    const text = lines.join("\n");
    const fences = createFences();
    expect(fences.before(docOf(text), 2000)).toBe("");
    lines[1000] = "```";
    const edited = docOf(lines.join("\n"));
    const read = vi.spyOn(edited, "iterLines");
    fences.forget(1001);
    expect(fences.before(edited, 2000)).toBe("```");
    // From the last place known above the edit, not from the top.
    expect(read.mock.calls[0]?.[0]).toBeGreaterThan(700);
    expect(fences.before(edited, 1001)).toBe("");
    expect(slow(lines.join("\n"), 2000)).toBe("```");
  });

  it("has an answer for the first line, and for lines at the places it keeps", () => {
    const text = `~~~\n${"a\n".repeat(600)}`;
    const fences = createFences();
    const doc = docOf(text);
    for (const line of [1, 2, 256, 257, 258, 512, 513, 514])
      expect(fences.before(doc, line)).toBe(line === 1 ? "" : "~~~");
  });
});
