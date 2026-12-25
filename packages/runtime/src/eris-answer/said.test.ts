// @vitest-environment jsdom
// A part written inside her words (ADR 0891): laid out among them as her answer comes, drawn as
// far as its fence has come, not read aloud, and drawn where her words are read as prose.
import { afterEach, describe, expect, it, vi } from "vitest";
import { prose } from "../eris/prose";
import { readAloud } from "../eris/speech-text";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { autoBlocks } from "./auto";
import { answerHub, SECONDS } from "./hub";
import { mountErisAnswers } from "./mount";
import { partFence } from "./said-parts";

const chart = (entries: Array<[string, number]>) =>
  JSON.stringify({
    type: "chart",
    kind: "bar",
    unit: "mm",
    entries: entries.map(([title, value]) => ({ title, value })),
  });
const fence = (body: string, closed = true) => `\`\`\`part\n${body}${closed ? "\n```" : ""}`;

afterEach(() => vi.useRealTimers());

describe("a part among her words", () => {
  it("stands where she wrote it, between what she says before and after", () => {
    const blocks = autoBlocks(
      [
        "토요일에 비가 가장 많이 옵니다.",
        "",
        fence(
          chart([
            ["금", 2],
            ["토", 8],
          ]),
        ),
        "",
        "- 우산 챙기기",
        "- 장화 꺼내기",
      ].join("\n"),
    );
    expect(blocks.map((block) => block.type)).toEqual(["lead", "chart", "list"]);
    expect(blocks[1]).toMatchObject({
      kind: "bar",
      unit: "mm",
      entries: [
        { title: "금", value: 2 },
        { title: "토", value: 8 },
      ],
    });
    // The words after a part are text, not a second lead.
    expect(
      autoBlocks(`첫 문장입니다.\n${fence(chart([["월", 1]]))}\n그다음 말입니다.`).map(
        (b) => b.type,
      ),
    ).toEqual(["lead", "chart", "text"]);
    // An answer that starts with a part has no lead: the words after it are text.
    expect(autoBlocks(`${fence(chart([["월", 1]]))}\n설명입니다.`).map((b) => b.type)).toEqual([
      "chart",
      "text",
    ]);
  });

  it("holds one part or a list of them; a part that does not read is left out, never shown as code", () => {
    const two = fence(
      '[{"type":"stat","label":"달걀","value":8,"unit":"개"},{"type":"progress","label":"장보기","value":1,"max":3}]',
    );
    expect(autoBlocks(`장 볼 것입니다.\n${two}`).map((block) => block.type)).toEqual([
      "lead",
      "stat",
      "progress",
    ]);
    const bad = fence('[{"type":"stat","label":"달걀"},{"type":"stat","label":"우유","value":2}]');
    const kept = autoBlocks(`장 볼 것입니다.\n${bad}`);
    expect(kept).toEqual([
      { type: "lead", text: "장 볼 것입니다." },
      { type: "stat", label: "우유", value: 2 },
    ]);
    for (const nothing of [
      fence("그냥 말"),
      fence(""),
      fence('{"type":"pie"}'),
      fence('"text"'),
      fence("42"),
    ])
      expect(autoBlocks(`답입니다.\n${nothing}`), nothing).toEqual([
        { type: "lead", text: "답입니다." },
      ]);
  });

  it("grows as she writes it: each entry shows once it is whole, and none comes and goes", () => {
    const whole = `이번 주 비입니다.\n${fence(
      chart([
        ["월", 3],
        ["화", 5],
        ["수", 6],
      ]),
    )}`;
    const seen: number[] = [];
    for (let end = 1; end <= whole.length; end += 1) {
      const blocks = autoBlocks(whole.slice(0, end));
      const part = blocks.find((block) => block.type === "chart");
      // Nothing but her lead and the chart, at any cut: no code, no half a fence as text.
      expect(
        blocks.every((block) => block.type === "lead" || block.type === "chart"),
        String(end),
      ).toBe(true);
      seen.push(part?.type === "chart" ? part.entries.length : 0);
    }
    // The entries only ever grow, one at a time, from none to three.
    expect(seen.every((count, i) => i === 0 || count >= (seen[i - 1] ?? 0))).toBe(true);
    expect([...new Set(seen)]).toEqual([0, 1, 2, 3]);
    expect(autoBlocks(whole.slice(0, 5))).toEqual([{ type: "lead", text: "이번 주" }]);
  });

  it("names hold together across her parts: a formula reads a control of another fence", () => {
    const stepper = fence(
      '{"type":"stepper","name":"guests","label":"인원","value":2,"min":1,"max":8}',
    );
    const eggs = fence('{"type":"stat","label":"달걀","value":"=guests * 2"}');
    expect(autoBlocks(`인원을 바꿔 보세요.\n${stepper}\n${eggs}`).map((b) => b.type)).toEqual([
      "lead",
      "stepper",
      "stat",
    ]);
    // With no control to name it, the part that reads it is left out; her words stay.
    expect(autoBlocks(`인원을 바꿔 보세요.\n${eggs}`).map((b) => b.type)).toEqual(["lead"]);
    // Twelve parts an answer at most, as in a card.
    const many = fence(
      `[${Array.from({ length: 20 }, (_, i) => `{"type":"text","text":"${i}"}`).join(",")}]`,
    );
    expect(autoBlocks(many)).toHaveLength(12);
  });

  it("is not read aloud, and her words around it are", () => {
    const said = `토요일에 비가 옵니다.\n${fence(chart([["토", 8]]))}\n우산을 챙기세요.`;
    const read = readAloud(said, "ko");
    expect(read.text).toContain("토요일에 비가 옵니다.");
    expect(read.text).toContain("우산을 챙기세요.");
    expect(read.text).not.toMatch(/chart|entries|part|mm|\{|\}/);
    expect(read.fenced).toBe(false);
    // Still open, the fence is skipped and said to be open, so its next piece is skipped too.
    expect(readAloud(`비가 옵니다.\n${fence(chart([["토", 8]]), false)}`, "ko")).toMatchObject({
      fenced: true,
    });
  });
});

describe("her answer place, as her words come", () => {
  function desk() {
    document.body.replaceChildren();
    const root = document.createElement("div");
    document.body.append(root);
    const ctx = {
      store: new Store(emptyState("ko")),
      wall: () => Date.parse("2026-12-22T10:00:00Z"),
    } as unknown as ShellCtx;
    mountErisAnswers(root, ctx);
    const parts = () => [...root.querySelectorAll<HTMLElement>(".eris-answers .desk-answer > *")];
    return { hub: answerHub(ctx), parts };
  }

  it("draws the chart as its entries come, in one element that is her answer's part", () => {
    vi.useFakeTimers();
    const d = desk();
    const turn = d.hub.turn("이번 주 비 얼마나 와?");
    const whole = `이번 주 비입니다.\n${fence(
      chart([
        ["월", 3],
        ["화", 5],
        ["수", 6],
      ]),
    )}\n수요일이 가장 많아요.`;
    const counts: number[] = [];
    for (let end = 12; end <= whole.length; end += 9) {
      turn.answer(whole.slice(0, end));
      vi.advanceTimersByTime(100);
      const view = d.parts()[1]?.querySelector("desk-universal-view") as unknown as
        | { data: { entries: unknown[] } }
        | undefined;
      counts.push(view?.data.entries.length ?? 0);
    }
    turn.end({ text: whole });
    expect(d.parts().map((part) => part.dataset.part)).toEqual(["lead", "chart", "text"]);
    expect(Math.max(...counts)).toBe(3);
    expect(counts.every((count, i) => i === 0 || count >= (counts[i - 1] ?? 0))).toBe(true);
    // Her lead is the element it was from the first: only the part that grows is drawn again.
    expect(d.parts()[0]?.textContent).toBe("이번 주 비입니다.");
  });

  it("an answer that holds a part of hers stays as long as a card, one of words alone as words do", () => {
    vi.useFakeTimers();
    const d = desk();
    const words = d.hub.turn("안녕");
    words.answer("안녕하세요. 무엇을 도와드릴까요?");
    vi.advanceTimersByTime(100);
    expect(d.hub.answers.list.at(-1)?.seconds).toBe(SECONDS.words);
    words.end({ text: "안녕하세요. 무엇을 도와드릴까요?" });
    const turn = d.hub.turn("비 얼마나 와?");
    turn.answer("이번 주 비입니다.");
    vi.advanceTimersByTime(100);
    expect(d.hub.answers.list.at(-1)?.seconds).toBe(SECONDS.words);
    turn.answer(`이번 주 비입니다.\n${fence(chart([["월", 3]]))}`);
    vi.advanceTimersByTime(100);
    expect(d.hub.answers.list.at(-1)?.seconds).toBe(SECONDS.template);
    // A table she only said is her words: it does not hold the answer longer.
    const table = d.hub.turn("표로");
    table.answer("표입니다.\n\n| 요일 | 비 |\n| --- | --- |\n| 월 | 3 |");
    vi.advanceTimersByTime(100);
    expect(d.hub.answers.list.at(-1)?.seconds).toBe(SECONDS.words);
  });
});

describe("her words read as prose", () => {
  const draw = (text: string) => {
    const root = document.createElement("div");
    root.append(...prose(document, text, partFence("ko")));
    return root;
  };

  it("draw a part where its fence stands, and never its code", () => {
    const root = draw(`토요일에 비가 옵니다.\n\n${fence(chart([["토", 8]]))}\n\n우산을 챙기세요.`);
    expect(root.querySelector("pre")).toBeNull();
    expect(
      root.querySelector(".ea-said-parts [data-part='chart'] desk-universal-view"),
    ).not.toBeNull();
    expect([...root.querySelectorAll("p")].map((p) => p.textContent)).toEqual([
      "토요일에 비가 옵니다.",
      "우산을 챙기세요.",
    ]);
    // Still open, it is drawn as far as it has come; with nothing that reads yet, nothing stands there.
    const open = draw(
      `비입니다.\n\n${fence('{"type":"stat","label":"달걀","value":8,"unit":"개"', false)}`,
    );
    expect(open.querySelector(".desk-number-value")?.textContent).toBe("8개");
    const empty = draw(`비입니다.\n\n${fence('{"type":"st', false)}`);
    expect(empty.querySelector("pre")).toBeNull();
    expect(empty.querySelector(".ea-said-parts")).toBeNull();
  });

  it("leave another fence its code block, and a reader without the drawer shows a part as code", () => {
    const code = draw("이렇게 씁니다.\n\n```js\nconst a = 1;\n```");
    expect(code.querySelector("pre code")?.textContent).toBe("const a = 1;");
    const plain = document.createElement("div");
    plain.append(...prose(document, fence(chart([["토", 8]]))));
    expect(plain.querySelector("pre code")?.textContent).toContain('"type":"chart"');
  });
});
