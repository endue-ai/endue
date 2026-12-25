// What goes to the paired chat (ADR 0960): long answers in parts cut where words end, her Markdown
// as the chat can draw it, messages in the order she says them, and one that did not go is no error.
import { describe, expect, it } from "vitest";
import { chatOf, PART_MAX, PARTS_MAX, partsOf, plainly } from "./chat";

describe("a long answer", () => {
  it("is cut where a paragraph, a sentence or a word ends", () => {
    expect(partsOf("짧은 답", 100)).toEqual(["짧은 답"]);
    expect(partsOf("", 100)).toEqual([]);
    const first = "가".repeat(70);
    expect(partsOf(`${first}\n\n${"나".repeat(60)}`, 100)).toEqual([first, "나".repeat(60)]);
    expect(partsOf(`${"One two. ".repeat(10)}`, 50)).toEqual([
      "One two. One two. One two. One two. One two.",
      "One two. One two. One two. One two. One two.",
    ]);
    // One word longer than a part is cut anyway, and nothing of it is lost.
    const word = "a".repeat(250);
    expect(partsOf(word, 100).join("")).toBe(word);
  });

  it("never cuts a letter in two, and ends after the most parts", () => {
    for (const part of partsOf("😀".repeat(130), 101)) expect(part).not.toMatch(/\p{Surrogate}/u);
    const parts = partsOf("말 ".repeat(PART_MAX * 4));
    expect(parts).toHaveLength(PARTS_MAX);
    expect(parts.at(-1)?.endsWith("…")).toBe(true);
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(3500);
  });
});

describe("her Markdown", () => {
  it("keeps bold, and says headings, links and lists as the chat can draw them", () => {
    const text = "## 오늘 **일정**\n\n\n- [회의](https://a.kr/m) 3시\n* `git status`\n  - 하나";
    expect(plainly(text)).toBe(
      "**오늘 일정**\n\n• 회의 (https://a.kr/m) 3시\n• `git status`\n  • 하나",
    );
    expect(plainly("[https://a.kr](https://a.kr)")).toBe("https://a.kr");
    expect(plainly("3 * 4 - 2 = 10")).toBe("3 * 4 - 2 = 10");
  });
});

describe("the messages", () => {
  const core = (fails = new Set<string>()) => {
    const calls: { method: string; params: Record<string, unknown> }[] = [];
    let id = 0;
    const call = async (method: string, params: Record<string, unknown>) => {
      // An early one takes longer than the ones after it.
      await new Promise((resolve) => setTimeout(resolve, calls.length ? 0 : 5));
      if (fails.has(String(params.text))) throw new Error("offline");
      calls.push({ method, params });
      id += 1;
      return { messageId: id };
    };
    return { calls, call: call as never };
  };

  it("go in the order she said them, with the buttons on the last part", async () => {
    const c = core();
    const chat = chatOf(c);
    const long = `${"가".repeat(3000)}\n\n${"나".repeat(3000)}`;
    const [first, second] = await Promise.all([
      chat.send(long, { choices: [{ id: "yes", label: "네" }] }),
      chat.send("다음", { quiet: true }),
      chat.edit(1, { text: "바뀐 말" }),
    ]);
    expect(c.calls.map((x) => [x.method, String(x.params.text)[0], !!x.params.choices])).toEqual([
      ["messenger.send", "가", false],
      ["messenger.send", "나", true],
      ["messenger.send", "다", false],
      ["messenger.edit", "바", false],
    ]);
    expect(first).toBe(2);
    expect(second).toBe(3);
  });

  it("one that did not go answers undefined, and the next one goes", async () => {
    const c = core(new Set(["첫째"]));
    const chat = chatOf(c);
    expect(await chat.send("첫째")).toBeUndefined();
    expect(await chat.send("둘째")).toBe(1);
    await expect(chat.edit(1, { text: "첫째" })).resolves.toBeUndefined();
    expect(await chat.film("첫째", "t1")).toBe(false);
    expect(await chat.film("이렇게", "t1")).toBe(true);
  });
});
