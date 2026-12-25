// @vitest-environment jsdom
// The parts the person acts in (ADR 0875, ADR 0894): steps on one line, moved along by its buttons
// and its names; a checklist whose drawn box follows the kit's; chips that send a line; tabs.
import { describe, expect, it } from "vitest";
import type { Did } from "./answers";
import { readBlocks } from "./blocks";
import { partWords } from "./copy";
import { type Hooks, renderBlocks } from "./render";

function draw(block: Record<string, unknown>, did: Did = {}) {
  const done: Array<[string, Did[string] | null]> = [];
  const said: string[] = [];
  const hooks: Hooks = {
    words: partWords("ko"),
    locale: "ko-KR",
    did: (part, value) => done.push([part, value]),
    say: (line) => said.push(line),
  };
  const [el] = renderBlocks(readBlocks([block]), did, hooks);
  if (!el) throw new Error("nothing was drawn");
  document.body.replaceChildren(el);
  return { el, done, said };
}

const sharing = {
  type: "steps",
  items: [
    { title: "회의 창 열기", text: "회의 앱에서 회의에 들어갑니다." },
    { title: "공유 누르기", text: "아래 막대의 공유 버튼을 누릅니다." },
    { title: "창 고르기" },
  ],
};

describe("steps in her answer", () => {
  const parts = (el: HTMLElement) => ({
    rows: [...el.querySelectorAll<HTMLElement>(".desk-step")],
    names: [...el.querySelectorAll<HTMLButtonElement>(".desk-step-name")],
    count: () => el.querySelector(".desk-steps-count")?.textContent,
    prev: el.querySelector<HTMLButtonElement>(".desk-steps-prev"),
    next: el.querySelector<HTMLButtonElement>(".desk-steps-next"),
  });
  const states = (rows: HTMLElement[]) =>
    rows.map((row) =>
      row.hasAttribute("aria-current") ? "on" : row.hasAttribute("data-done") ? "done" : "",
    );

  it("shows every step's name, and the text of the one the person is on alone", () => {
    const { el } = draw(sharing);
    const { rows, names, count } = parts(el);
    expect(names.map((name) => name.textContent)).toEqual([
      "1회의 창 열기",
      "2공유 누르기",
      "3창 고르기",
    ]);
    expect(states(rows)).toEqual(["on", "", ""]);
    expect(rows.map((row) => row.getAttribute("aria-current"))).toEqual(["step", null, null]);
    expect(count()).toBe("1 / 3");
    // The other steps' text is not there for a reader or Tab; a step with none says nothing of it.
    const texts = [...el.querySelectorAll(".desk-step-text")];
    expect(texts.map((text) => text.hasAttribute("inert"))).toEqual([false, true]);
    expect(names.map((name) => name.getAttribute("aria-expanded"))).toEqual([
      "true",
      "false",
      null,
    ]);
  });

  it("moves along by next and previous, and by a press on a step's name, each kept", () => {
    const { el, done } = draw(sharing);
    const { rows, names, count, prev, next } = parts(el);
    expect([prev?.disabled, next?.disabled]).toEqual([true, false]);
    next?.click();
    expect(states(rows)).toEqual(["done", "on", ""]);
    // A step done has a check in place of its number.
    expect(rows[0]?.querySelector(".desk-step-node svg")?.getAttribute("data-icon")).toBe("check");
    names[2]?.click();
    expect(states(rows)).toEqual(["done", "done", "on"]);
    expect([count(), prev?.disabled, next?.disabled]).toEqual(["3 / 3", false, true]);
    // Pressed again, or past the end, it stays and says nothing twice.
    names[2]?.click();
    next?.click();
    names[0]?.click();
    expect(done).toEqual([
      ["0", 1],
      ["0", 2],
      ["0", 0],
    ]);
    expect(rows[0]?.querySelector(".desk-step-node")?.textContent).toBe("1");
  });

  it("stands where the person left it, on the last one there is when there are fewer now", () => {
    expect(states(parts(draw(sharing, { "0": 1 }).el).rows)).toEqual(["done", "on", ""]);
    expect(states(parts(draw(sharing, { "0": 9 }).el).rows)).toEqual(["done", "done", "on"]);
    expect(states(parts(draw(sharing, { "0": "x" }).el).rows)).toEqual(["on", "", ""]);
  });
});

describe("a checklist in her answer", () => {
  it("is the kit's check, named by its words, its drawn box beside it", () => {
    const { el, done } = draw({
      type: "checklist",
      items: [{ text: "마이크 확인", done: true }, { text: "알림 **끄기**" }],
    });
    const boxes = [...el.querySelectorAll<HTMLInputElement>("input.desk-check")];
    expect(boxes.map((box) => box.checked)).toEqual([true, false]);
    expect(boxes.map((box) => box.labels?.[0]?.textContent)).toEqual(["마이크 확인", "알림 끄기"]);
    // The drawn box follows the check before it, so it stands right after it.
    for (const box of boxes)
      expect(box.nextElementSibling?.classList.contains("desk-tick")).toBe(true);
    boxes[1]?.click();
    expect(done).toEqual([["0", [true, true]]]);
    expect(boxes.map((box) => box.checked)).toEqual([true, true]);
  });
});

describe("choices, next lines and tabs", () => {
  it("a choice is pressed alone and sends its line; a next line is sent as it is written", () => {
    const { el, done, said } = draw({
      type: "choices",
      items: ["A로 할게", "B로 할게"],
      say: "{choice}. {choice}!",
    });
    const chips = [...el.querySelectorAll<HTMLButtonElement>(".desk-chip")];
    chips[1]?.click();
    chips[0]?.click();
    expect(chips.map((chip) => chip.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    expect(done.at(-1)).toEqual(["0", "A로 할게"]);
    expect(said).toEqual(["B로 할게. B로 할게!", "A로 할게. A로 할게!"]);
    const actions = draw({ type: "actions", items: [{ title: "캘린더에 넣기", say: "넣어 줘" }] });
    const [action] = actions.el.querySelectorAll<HTMLButtonElement>(".desk-chip");
    expect([action?.textContent, action?.title]).toEqual(["캘린더에 넣기", "넣어 줘"]);
    action?.click();
    expect(actions.said).toEqual(["넣어 줘"]);
  });

  it("a tab shows its parts alone and is kept", () => {
    const { el, done } = draw({
      type: "tabs",
      items: [
        { title: "오늘", blocks: [{ type: "text", text: "회의 두 개" }] },
        { title: "내일", blocks: [{ type: "text", text: "비어 있음" }] },
      ],
    });
    const tabs = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    tabs[1]?.click();
    expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "true"]);
    expect(el.querySelector('[role="tabpanel"]')?.textContent).toBe("비어 있음");
    expect(done).toEqual([["0", 1]]);
  });
});
