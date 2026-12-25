// @vitest-environment jsdom
// An agent's whole answer in its bubble (ADR 0796): its shape kept, nothing in it run or followed.
import { expect, test } from "vitest";
import { SAID_TEXT, saidBlocks } from "./said-text";

const html = (text: string) =>
  saidBlocks(text)
    .map((b) => b.outerHTML)
    .join("");

test("paragraphs, lists, headings and code keep their shape", () => {
  expect(
    html("## 원인\n토큰을 **초**로 비교했어요.\n\n- `a.ts` 고침\n- 테스트\n\n1. 먼저\n2. 다음"),
  ).toBe(
    "<p><strong>원인</strong></p><p>토큰을 <strong>초</strong>로 비교했어요.</p>" +
      "<ul><li><code>a.ts</code> 고침</li><li>테스트</li></ul><ol><li>먼저</li><li>다음</li></ol>",
  );
  expect(html("```ts\nconst a = 1;\n```")).toBe(
    '<pre class="desk-code"><code>const a = 1;</code></pre>',
  );
});

test("a link reads as its words, and markup in the answer stays text", () => {
  expect(html("See [the PR](https://example.com/1) <img src=x onerror=alert(1)>")).toBe(
    "<p>See the PR &lt;img src=x onerror=alert(1)&gt;</p>",
  );
});

test("a long answer is cut", () => {
  const text = saidBlocks("가".repeat(SAID_TEXT + 50))
    .map((b) => b.textContent)
    .join("");
  expect(text).toHaveLength(SAID_TEXT + 1);
  expect(text.endsWith("…")).toBe(true);
});
