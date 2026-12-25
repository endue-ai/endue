// @vitest-environment jsdom
// Her line on the island as it reads (hud-markdown.js): her answers come in Markdown, and the
// island showed their marks ("- **일정:** ..."). A list item is a bullet, bold and code are drawn,
// a link is its words, and nothing in her line becomes markup.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { mountHud } from "../ui/hud.js";
import { drawMarkdown, inlineRuns, mdBlocks } from "../ui/hud-markdown.js";
import { catalog } from "./english";

const html = readFileSync(join(import.meta.dirname, "../ui/hud.html"), "utf8");

describe("her line in blocks", () => {
  it("reads her morning answer as the island showed it, without its marks", () => {
    const text =
      "오늘 해야 할 일은 확인된 게 없어요.\n- **일정:** 오늘은 일정이 없어요.\n- **메일:** 중요한 메일이 없어요.";
    expect(mdBlocks(text)).toEqual([
      { mark: "", runs: [{ text: "오늘 해야 할 일은 확인된 게 없어요." }] },
      {
        mark: "•",
        runs: [{ text: "일정:", strong: true }, { text: " 오늘은 일정이 없어요." }],
      },
      {
        mark: "•",
        runs: [{ text: "메일:", strong: true }, { text: " 중요한 메일이 없어요." }],
      },
    ]);
  });

  it("numbers an ordered item, bolds a heading, and leaves out rules, fences and blank lines", () => {
    const text = "## 결과\n\n1. 첫째\n2) 둘째\n---\n```\n> 인용이에요";
    expect(mdBlocks(text)).toEqual([
      { mark: "", runs: [{ text: "결과", strong: true }] },
      { mark: "1.", runs: [{ text: "첫째" }] },
      { mark: "2.", runs: [{ text: "둘째" }] },
      { mark: "", runs: [{ text: "인용이에요" }] },
    ]);
    expect(mdBlocks("")).toEqual([]);
    expect(mdBlocks("   \n\n")).toEqual([]);
  });

  it("draws code, italic, links and bold inside bold", () => {
    expect(inlineRuns("Run `just check` and *then* see [the PR](https://x.dev/1).")).toEqual([
      { text: "Run " },
      { text: "just check", code: true },
      { text: " and " },
      { text: "then", em: true },
      { text: " see " },
      { text: "the PR" },
      { text: "." },
    ]);
    expect(inlineRuns("**Claude Code** v2.1.354: 설치됨")).toEqual([
      { text: "Claude Code", strong: true },
      { text: " v2.1.354: 설치됨" },
    ]);
    expect(inlineRuns("**_both_**")).toEqual([{ text: "both", strong: true, em: true }]);
  });

  it("keeps stars, underscores and a minus that are not marks", () => {
    expect(inlineRuns("2 * 3 * 4 = 24, snake_case_name, -6도")).toEqual([
      { text: "2 * 3 * 4 = 24, snake_case_name, -6도" },
    ]);
    expect(mdBlocks("-6도까지 내려가요")).toEqual([
      { mark: "", runs: [{ text: "-6도까지 내려가요" }] },
    ]);
    // An unclosed mark stays as it was typed.
    expect(inlineRuns("**반쯤 온 굵은 글")).toEqual([{ text: "**반쯤 온 굵은 글" }]);
  });
});

describe("drawn on the island", () => {
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  });

  it("puts each block on a line of its own when shown whole, and in one line otherwise", () => {
    const el = document.createElement("p");
    drawMarkdown(document, el, "앞줄이에요.\n- **굵게** 뒤", "done", true);
    expect(el.textContent).toBe("앞줄이에요.\n• 굵게 뒤");
    expect(el.querySelector("strong")?.textContent).toBe("굵게");
    drawMarkdown(document, el, "앞줄이에요.\n- **굵게** 뒤", "done", false);
    expect(el.textContent).toBe("앞줄이에요. • 굵게 뒤");
  });

  it("never turns her words into markup", () => {
    const el = document.createElement("p");
    drawMarkdown(document, el, '<img src=x onerror="alert(1)"> **<b>x</b>**', "done", false);
    expect(el.querySelector("img")).toBeNull();
    expect(el.querySelector("b")).toBeNull();
    expect(el.textContent).toBe('<img src=x onerror="alert(1)"> <b>x</b>');
  });

  it("still sets the number to say apart inside bold", () => {
    const el = document.createElement("p");
    drawMarkdown(document, el, "Say **send 47**.", "asking", false);
    expect(el.querySelector("strong .code")?.textContent).toBe("47");
  });

  it("shows her spoken line on the island without its marks", () => {
    const words = {
      t: (id: string) => String(catalog("en")[id] ?? id),
      load: async () => {},
      language: () => "en",
    };
    const hud = mountHud(document, () => {}, words, { frame: (run: () => void) => run() });
    hud.show({
      ring: "speaking",
      heard: "",
      line: "- **Claude Code** v2.1.354: installed",
      follow: 0,
      choices: [],
      lang: "en",
    });
    const line = document.getElementById("hud-line") as HTMLElement;
    expect(line.hidden).toBe(false);
    expect(line.textContent).toBe("• Claude Code v2.1.354: installed");
    expect(line.querySelector("strong")?.textContent).toBe("Claude Code");
  });
});
