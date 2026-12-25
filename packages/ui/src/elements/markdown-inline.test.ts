import { describe, expect, it } from "vitest";
import { type Inline, parseInline, type Span, spansOf } from "./markdown-inline";

/** What a text says, as tags: `**a**` is `<strong>a</strong>`. */
const said = (text: string) => parseInline(text).map(tag).join("");

function tag(inline: Inline): string {
  if (inline.kind === "text") return inline.text;
  if (inline.kind === "code") return `<code>${inline.text}</code>`;
  if (inline.kind === "image") return `<img ${inline.alt}|${inline.address}>`;
  const inner = inline.children.map(tag).join("");
  if (inline.kind === "link") return `<a ${inline.href}>${inner}</a>`;
  return `<${inline.kind}>${inner}</${inline.kind}>`;
}

const nested = (inlines: Inline[]): number =>
  Math.max(0, ...inlines.map((one) => ("children" in one ? 1 + nested(one.children) : 0)));

describe("the inline spans of Markdown", () => {
  it.each([
    ["*quick* and **bold**", "<em>quick</em> and <strong>bold</strong>"],
    ["_quick_ and __bold__", "<em>quick</em> and <strong>bold</strong>"],
    ["***both***", "<em><strong>both</strong></em>"],
    ["**bold with *both* in it**", "<strong>bold with <em>both</em> in it</strong>"],
    ["*em with **both***", "<em>em with <strong>both</strong></em>"],
    ["*a**b*", "<em>a**b</em>"],
    ["~~gone~~ stays", "<strike>gone</strike> stays"],
    ["**a ~~b~~**", "<strong>a <strike>b</strike></strong>"],
    ["** not bold ** * nor this *", "** not bold ** * nor this *"],
    ["**never closed", "**never closed"],
    ["*a **b* c", "*a *<em>b</em> c"],
    ["****", "****"],
  ])("emphasis: %s", (text, expected) => expect(said(text)).toBe(expected));

  it.each([
    ['**"굵게"**는 됩니다', '<strong>"굵게"</strong>는 됩니다'],
    ["**중요:**내용", "<strong>중요:</strong>내용"],
    ["_기울임_은 됩니다", "<em>기울임</em>은 됩니다"],
    ["3~5일, 네~ 좋아요~", "3~5일, 네~ 좋아요~"],
    ["~~~세 개~~~", "~~~세 개~~~"],
    ["2026_상반기_보고서.pdf", "2026_상반기_보고서.pdf"],
    ["프로젝트_회의_정리", "프로젝트_회의_정리"],
    ["snake_case_name and __init__.py", "snake_case_name and <strong>init</strong>.py"],
    ["5* 호텔, 4* 호텔", "5* 호텔, 4* 호텔"],
    ["**重要**です", "<strong>重要</strong>です"],
    // The letters of a Korean word as a Mac writes a file's name, one by one.
    [`**${"굵게".normalize("NFD")}**는`, `<strong>${"굵게".normalize("NFD")}</strong>는`],
  ])("words beside a mark: %s", (text, expected) => expect(said(text)).toBe(expected));

  it.each([
    ["`code`", "<code>code</code>"],
    ["`` a ` b ``", "<code>a ` b</code>"],
    ["``never closed` here", "``never closed` here"],
    ["`**not bold**` **bold**", "<code>**not bold**</code> <strong>bold</strong>"],
    ["**a `**` b**", "<strong>a <code>**</code> b</strong>"],
    ["\\*as typed\\* \\_\\` \\\\ C:\\dir", "*as typed* _` \\ C:\\dir"],
    ["\\~\\|\\$\\!", "~|$!"],
  ])("code and escapes: %s", (text, expected) => expect(said(text)).toBe(expected));

  it.each([
    ["[a](https://b.c)", "<a https://b.c>a</a>"],
    ['[a](https://b.c "the title")', "<a https://b.c>a</a>"],
    ["[a](https://b.c/x_(y))", "<a https://b.c/x_(y)>a</a>"],
    ["[a](<https://b.c/x y>)", "<a https://b.c/x y>a</a>"],
    ["[**a** [b]](https://b.c)", "<a https://b.c><strong>a</strong> [b]</a>"],
    ["[other](other.md) [bad](javascript:x)", "other bad"],
    ["[not a link] (x) [nor this][x]", "[not a link] (x) [nor this][x]"],
    ["[](https://b.c)", "[](https://b.c)"],
    ["[a](https://b.c", "[a](https://b.c"],
    [
      "<https://b.c/d> <mailto:a@b.c>",
      "<a https://b.c/d>https://b.c/d</a> <a mailto:a@b.c>mailto:a@b.c</a>",
    ],
    ['<img src="x"> <b>', '<img src="x"> <b>'],
    ["**[a](https://b.c)**", "<strong><a https://b.c>a</a></strong>"],
    ["[a `]` b](https://b.c)", "<a https://b.c>a <code>]</code> b</a>"],
  ])("links: %s", (text, expected) => expect(said(text)).toBe(expected));

  it.each([
    ["![A red bicycle](bike.png)", "<img A red bicycle|bike.png>"],
    ["![](<스크린샷 2026-12-25.png>)", "<img |스크린샷 2026-12-25.png>"],
    ["![a \\] b](x\\(1\\).png)", "<img a ] b|x(1).png>"],
    [
      "[![build](https://b.c/i.svg)](https://b.c)",
      "<a https://b.c><img build|https://b.c/i.svg></a>",
    ],
    ["![a](screen shot.png)", "![a](screen shot.png)"],
    [
      `![a](data:image/png;base64,${"A".repeat(5000)})`,
      `<img a|data:image/png;base64,${"A".repeat(5000)}>`,
    ],
  ])("images: %.60s", (text, expected) => expect(said(text)).toBe(expected));

  it("spans cover the whole text, in order", () => {
    const texts = [
      "a **b *c* d** ~~e~~ `f` [g](h) ![i](j) <https://k.l> \\* _m",
      "",
      "*",
      "`",
      "[",
    ];
    const flat = (spans: Span[]) => {
      let at = spans[0]?.from ?? 0;
      for (const span of spans) {
        expect(span.from).toBe(at);
        at = span.to;
        if ("children" in span) {
          expect(span.children[0]?.from).toBe(span.start);
          expect(flat(span.children)).toBe(span.end);
        }
      }
      return at;
    };
    for (const text of texts) expect(flat(spansOf(text))).toBe(text.length);
  });

  it.each([
    "[",
    "![",
    "(",
    "[a](",
    "[a](b",
    '[a](b "',
    "<https://",
    "*a ",
    "*a",
    "a* ",
    "**a _b ",
    "`` ` ",
    "\\",
    "~~a",
    "[[a](b)",
    "![a](<",
  ])("a long line of %s ends soon and nests no deeper than it draws", (piece) => {
    const text = piece.repeat(Math.ceil(200_000 / piece.length));
    const started = performance.now();
    const inlines = parseInline(text);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(nested(inlines)).toBeLessThanOrEqual(52);
  });
});
