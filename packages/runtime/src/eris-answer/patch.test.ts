// @vitest-environment jsdom
// An answer put right in place (ADR 0890): a card's part that does not read is left out and named
// while the others show; `desk.eris.card.update` sets, takes out or adds parts of the answer on
// screen; and an answer whose parts change draws only the ones that differ.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseRules } from "../../../ui/src/elements/test-css";
import { CARD, mountErisCard, UPDATE } from "../eris-card/commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import type { Did } from "./answers";
import { type Block, readBlocks } from "./blocks";
import { answerHub } from "./hub";
import { readBlocksLoose } from "./loose";
import { mountErisAnswers } from "./mount";
import { patched, readChange } from "./patch";
import { varsOf } from "./resolve";

type Run = (args?: unknown, from?: unknown) => unknown;

function desk() {
  document.body.replaceChildren();
  const root = document.createElement("div");
  document.body.append(root);
  const commands = new Map<string, Run>();
  const ctx = {
    store: new Store(emptyState("ko")),
    wall: () => Date.parse("2026-12-22T10:00:00Z"),
    runtime: {
      commands: {
        define: (id: string, spec: { run: Run }) => {
          commands.set(id, spec.run);
          return () => commands.delete(id);
        },
        run: () => Promise.resolve(),
      },
    },
  } as unknown as ShellCtx;
  mountErisAnswers(root, ctx);
  mountErisCard(ctx, { call: () => Promise.resolve({}) });
  const run = (id: string, args: unknown) =>
    Promise.resolve(commands.get(id)?.(args, { caller: "agent:eris" })) as Promise<
      Record<string, unknown>
    >;
  const parts = () => [...root.querySelectorAll<HTMLElement>(".eris-answers .desk-answer > *")];
  return { ctx, root, run, parts, hub: answerHub(ctx) };
}

/** The first box of a checklist part. */
const box = (part: HTMLElement | undefined) => part?.querySelector("input") as HTMLInputElement;

const lead = { type: "lead", text: "장보기 목록입니다." };
const list = { type: "checklist", items: [{ text: "달걀" }, { text: "우유" }] };
const guests = {
  type: "stepper",
  name: "guests",
  label: "인원",
  value: 2,
  min: 1,
  max: 8,
  unit: "명",
};
const eggs = { type: "stat", label: "달걀", value: "=guests * 2", unit: "개" };

afterEach(() => vi.useRealTimers());

describe("a card's part that does not read", () => {
  it("is left out and named where it stood, and the others are the answer", () => {
    const { blocks, dropped } = readBlocksLoose([
      lead,
      { type: "stat", label: "달걀" },
      list,
      { type: "pie", slices: [] },
    ]);
    expect(blocks.map((block) => block.type)).toEqual(["lead", "checklist"]);
    expect(dropped).toEqual([
      { at: "blocks[1]", why: "blocks[1].value is needed." },
      { at: "blocks[3]", why: expect.stringMatching(/^blocks\[3\]\.type is one of lead, text/) },
    ]);
    // Nothing wrong, nothing said.
    expect(readBlocksLoose([lead, list])).toEqual({
      blocks: readBlocks([lead, list]),
      dropped: [],
    });
  });

  it("a formula that reads no control goes, named by where it stood among the parts given", () => {
    const { blocks, dropped } = readBlocksLoose([
      { type: "text" },
      guests,
      { type: "stat", label: "빵", value: "=guest * 3" },
      eggs,
    ]);
    expect(blocks.map((block) => block.type)).toEqual(["stepper", "stat"]);
    expect(dropped.map((each) => each.at)).toEqual(["blocks[0]", "blocks[2]"]);
    expect(dropped[1]?.why).toBe("blocks[2].value reads guest; the names here are guests.");
  });

  it("a control that does not read takes the parts that read it along; a second of its name goes", () => {
    const gone = readBlocksLoose([{ ...guests, max: 0 }, eggs, lead]);
    expect(gone.blocks.map((block) => block.type)).toEqual(["lead"]);
    expect(gone.dropped.map((each) => each.at)).toEqual(["blocks[0]", "blocks[1]"]);
    expect(gone.dropped[1]?.why).toMatch(
      /blocks\[1\]\.value reads guests; the answer has no slider/,
    );
    const twice = readBlocksLoose([guests, { ...guests, label: "또 인원" }, eggs]);
    expect(twice.blocks.map((block) => block.type)).toEqual(["stepper", "stat"]);
    expect(twice.dropped).toEqual([
      { at: "blocks[1]", why: "blocks[1].name is guests, the name of blocks[0] too." },
    ]);
    // A seventh control is one too many: it goes, the six stay.
    const seven = readBlocksLoose(
      [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...guests, name: `v${n}`, label: `V${n}` })),
    );
    expect(seven.blocks).toHaveLength(6);
    expect(seven.dropped).toEqual([
      { at: "blocks[6]", why: "blocks holds at most 6 sliders and steppers." },
    ]);
  });

  it("refuses the card only when no part reads, or the parts are no list of 1 to 12", () => {
    expect(() => readBlocksLoose([{ type: "stat" }, { type: "pie" }])).toThrow(
      /^No part of blocks reads: blocks\[0\]\.label is needed\. blocks\[1\]\.type is one of/,
    );
    expect(() => readBlocksLoose("lead")).toThrow(/blocks must be a list/);
    expect(() => readBlocksLoose([])).toThrow(/blocks holds 1 to 12 items/);
    expect(() => readBlocksLoose(Array.from({ length: 13 }, () => lead))).toThrow(
      /blocks holds 1 to 12 items/,
    );
  });

  it("the card shows the parts that read and says back the one it left out, to put right in place", async () => {
    const d = desk();
    const shown = await d.run(CARD, {
      title: "장보기",
      blocks: [lead, { type: "stat", label: "달걀" }, list],
    });
    expect(shown).toEqual({
      shown: true,
      answer: 1,
      seconds: 60,
      parts: ["lead", "checklist"],
      dropped: [{ at: "blocks[1]", why: "blocks[1].value is needed." }],
      fix: "desk.eris.card.update puts a part right in place; the others are on screen.",
    });
    expect(d.parts().map((part) => part.dataset.part)).toEqual(["lead", "checklist"]);
    // A template's data is small: wrong, it is refused whole, as before.
    await expect(d.run(CARD, { template: "number", data: { label: "x" } })).rejects.toThrow(
      /the number template's data is/,
    );
  });
});

describe("a change to an answer in place", () => {
  const blocks = (): Block[] => readBlocks([lead, guests, eggs, list]);

  it("sets, takes out and adds parts by their place, and what the person did moves with its part", () => {
    const did: Did = { "1": 4, "3": [true, false] };
    const next = patched(
      blocks(),
      did,
      readChange({
        set: [{ index: 2, block: { ...eggs, label: "달걀 (넉넉히)", value: "=guests * 3" } }],
        remove: [0],
        append: [{ type: "text", text: "토요일 아침까지." }],
      }),
    );
    expect(next.blocks.map((block) => block.type)).toEqual([
      "stepper",
      "stat",
      "checklist",
      "text",
    ]);
    // The stepper moved from 1 to 0, the checklist from 3 to 2; each keeps what was done in it.
    expect(next.did).toEqual({ "0": 4, "2": [true, false] });
    // What was done in a part that is set anew goes with the old part.
    const reset = patched(
      blocks(),
      did,
      readChange({ set: [{ index: 1, block: { ...guests, max: 20 } }] }),
    );
    expect(reset.did).toEqual({ "3": [true, false] });
  });

  it("moves what was done inside a tab with the tab's part", () => {
    const tabs = {
      type: "tabs",
      items: [
        { title: "오늘", blocks: [list] },
        { title: "내일", blocks: [list] },
      ],
    };
    const next = patched(
      readBlocks([lead, { type: "text", text: "둘로 나눴습니다." }, tabs]),
      { "2": 1, "2.1.0": [false, true] },
      readChange({ remove: [1] }),
    );
    expect(next.did).toEqual({ "1": 1, "1.1.0": [false, true] });
  });

  it("refuses a change that does not fit, saying what to change", () => {
    const change = (args: unknown) => patched(blocks(), {}, readChange(args));
    expect(() => readChange("set")).toThrow(/A change is \{ set\?: \[\{ index, block \}\]/);
    expect(() => readChange({})).toThrow(/The change holds nothing/);
    expect(() => readChange({ set: [{ index: -1, block: lead }] })).toThrow(
      /set\[0\]\.index is a part's place in the answer, from 0/,
    );
    expect(() => readChange({ set: [{ index: 0, block: { type: "stat", label: "x" } }] })).toThrow(
      /set\[0\]\.block\.value is needed/,
    );
    expect(() => readChange({ append: [{ type: "pie" }] })).toThrow(/append\[0\]\.type is one of/);
    expect(() => change({ remove: [4] })).toThrow(
      /remove names part 4; the answer's parts are 0 to 3/,
    );
    expect(() => change({ set: [{ index: 9, block: lead }] })).toThrow(/set names part 9/);
    expect(() => change({ remove: [0, 1, 2, 3] })).toThrow(/would leave the answer no part/);
    expect(() => change({ append: Array.from({ length: 9 }, () => lead) })).toThrow(
      /An answer holds at most 12 parts; this would make 13/,
    );
    // The answer's names still hold together after the change.
    expect(() => change({ remove: [1] })).toThrow(/parts\[1\]\.value reads guests/);
    expect(() => change({ append: [guests] })).toThrow(
      /parts\[4\]\.name is guests, the name of parts\[1\] too/,
    );
  });

  it("changes the answer in her place: the parts that stay keep their element and what they hold", async () => {
    const d = desk();
    await d.run(CARD, { title: "장보기", blocks: [lead, guests, eggs, list] });
    const before = d.parts();
    const [more] = [before[1]?.querySelectorAll<HTMLButtonElement>("button")[1]];
    more?.click();
    box(before[3]).click();
    expect(d.parts()[2]?.querySelector(".desk-number-value")?.textContent).toBe("6개");
    const said = await d.run(UPDATE, {
      title: "장보기 (수정)",
      set: [{ index: 0, block: { type: "lead", text: "장보기 목록을 고쳤습니다." } }],
      append: [{ type: "rows", items: [{ label: "빵", value: "=guests * 3" }] }],
    });
    expect(said).toEqual({
      updated: true,
      answer: 1,
      parts: ["lead", "stepper", "stat", "checklist", "rows"],
    });
    const after = d.parts();
    expect(after[0]).not.toBe(before[0]);
    expect(after[0]?.textContent).toBe("장보기 목록을 고쳤습니다.");
    // The stepper and the checklist are the same elements, as the person left them.
    expect(after[1]).toBe(before[1]);
    expect(after[3]).toBe(before[3]);
    expect(after[1]?.querySelector(".desk-control-value")?.textContent).toBe("3명");
    expect(box(after[3]).checked).toBe(true);
    // The new part reads the stepper where it stands, and follows it; only it settles in.
    expect(after[4]?.querySelector("dd")?.textContent).toBe("9");
    expect(after.map((part) => part.hasAttribute("data-fresh"))).toEqual([
      false,
      false,
      false,
      false,
      true,
    ]);
    more?.click();
    expect(d.parts()[4]?.querySelector("dd")?.textContent).toBe("12");
    expect(d.parts()[2]?.querySelector(".desk-number-value")?.textContent).toBe("8개");
    expect(d.root.querySelector(".ea-title")?.textContent).toBe("장보기 (수정)");
  });

  it("changes another answer by its position, and says when there is none", async () => {
    const d = desk();
    await expect(d.run(UPDATE, { remove: [0] })).rejects.toThrow(
      /There is no answer on screen to change/,
    );
    await d.run(CARD, { title: "첫째", blocks: [lead, list] });
    await d.run(CARD, { title: "둘째", blocks: [lead] });
    expect(await d.run(UPDATE, { answer: 1, remove: [1] })).toEqual({
      updated: true,
      answer: 1,
      parts: ["lead"],
    });
    expect(d.hub.answers.list.map((answer) => answer.blocks.length)).toEqual([1, 1]);
    // The place still shows the second; the first changed behind its dot.
    expect(d.root.querySelector(".ea-title")?.textContent).toBe("둘째");
    await expect(d.run(UPDATE, { answer: 3, remove: [0] })).rejects.toThrow(
      /There is no answer 3; you keep 2/,
    );
    await expect(d.run(UPDATE, { answer: 2, remove: [0] })).rejects.toThrow(
      /would leave the answer no part/,
    );
  });

  it("an answer paged away follows a change to its control, and still does when it is back", async () => {
    const d = desk();
    const bread = { type: "chart", entries: [{ title: "빵", value: "=guests * 3" }] };
    await d.run(CARD, { title: "첫째", blocks: [guests, eggs, bread] });
    await d.run(CARD, { title: "둘째", blocks: [lead] });
    await d.run(UPDATE, { answer: 1, set: [{ index: 0, block: { ...guests, value: 4 } }] });
    d.root.querySelector<HTMLElement>(".ea-prev")?.click();
    const [stepper, , chart] = d.parts();
    const eggsNow = () => d.parts()[1]?.querySelector(".desk-number-value")?.textContent;
    const breadNow = () => chart?.querySelector(".desk-table tbody td:last-child")?.textContent;
    expect([eggsNow(), breadNow()]).toEqual(["8개", "12"]);
    stepper?.querySelectorAll<HTMLButtonElement>("button")[1]?.click();
    expect([eggsNow(), breadNow()]).toEqual(["10개", "15"]);
  });

  it("an answer laid out from her words, once changed, is hers as composed: later words leave it", async () => {
    vi.useFakeTimers();
    const d = desk();
    const turn = d.hub.turn("장 볼 것 알려 줘");
    turn.answer("달걀과 우유를 사세요.");
    vi.advanceTimersByTime(100);
    expect(d.hub.answers.list.at(-1)?.tier).toBe("words");
    await d.run(UPDATE, { append: [list] });
    expect(d.hub.answers.list.at(-1)?.tier).toBe("blocks");
    turn.answer("달걀과 우유를 사세요. 그리고 빵도요.");
    vi.advanceTimersByTime(100);
    turn.end({ text: "달걀과 우유를 사세요. 그리고 빵도요." });
    expect(d.hub.answers.list.at(-1)?.blocks.map((block) => block.type)).toEqual([
      "lead",
      "checklist",
    ]);
  });
});

describe("an answer whose parts change", () => {
  it("draws only the parts that differ as her words come: the others keep their element", () => {
    vi.useFakeTimers();
    const d = desk();
    const turn = d.hub.turn("어떻게 해?");
    turn.answer("세 단계입니다.\n\n- [ ] 달걀 사기");
    vi.advanceTimersByTime(100);
    const first = d.parts();
    expect(first.map((part) => part.dataset.part)).toEqual(["lead", "checklist"]);
    // The first drawing of an answer settles in as a whole, not part by part.
    expect(first.some((part) => part.hasAttribute("data-fresh"))).toBe(false);
    box(first[1]).click();
    turn.answer("세 단계입니다.\n\n- [ ] 달걀 사기\n- [ ] 우유 사기\n\n내일 아침까지면 됩니다.");
    vi.advanceTimersByTime(100);
    const next = d.parts();
    expect(next.map((part) => part.dataset.part)).toEqual(["lead", "checklist", "text"]);
    expect(next[0]).toBe(first[0]);
    // The checklist grew: drawn again in its place, with the box the person ticked still ticked.
    expect(next[1]).not.toBe(first[1]);
    expect(box(next[1]).checked).toBe(true);
    expect(next.map((part) => part.hasAttribute("data-fresh"))).toEqual([false, false, true]);
    // Fewer parts: the ones past the end go.
    turn.end({ text: "세 단계입니다." });
    expect(d.parts().map((part) => part.dataset.part)).toEqual(["lead"]);
    expect(d.parts()[0]).toBe(first[0]);
  });

  it("a card in place of her words draws every part anew, and none of them settles in alone", async () => {
    vi.useFakeTimers();
    const d = desk();
    const turn = d.hub.turn("달걀 몇 개?");
    turn.answer("장보기 목록입니다.");
    vi.advanceTimersByTime(100);
    const [said] = d.parts();
    await d.run(CARD, { title: "장보기", blocks: [lead, guests, eggs] });
    const card = d.parts();
    expect(card.map((part) => part.dataset.part)).toEqual(["lead", "stepper", "stat"]);
    expect(card[0]).not.toBe(said);
    expect(card.some((part) => part.hasAttribute("data-fresh"))).toBe(false);
  });

  it("a part that is new at the end settles in, and stays still under reduced motion", () => {
    const css = readFileSync(join(import.meta.dirname, "parts.css"), "utf8");
    const rules = parseRules(css);
    expect(
      rules.find((rule) => rule.selector.endsWith(".desk-answer > [data-fresh]"))?.declarations
        .animation,
    ).toBe("ea-in var(--motion-base) var(--ease-out-expo)");
    const still = rules.filter((rule) => rule.selector.includes(".desk-answer > [data-fresh]"));
    expect(still.some((rule) => rule.declarations.animation === "none")).toBe(true);
  });

  it("the names of a drawing are set anew: a control that stands as it stood keeps the person's value", () => {
    const before = readBlocks([guests, eggs]);
    const vars = varsOf(before, {});
    let heard = 0;
    vars.on(() => {
      heard += 1;
    });
    // Moved, and not yet kept with the answer.
    vars.set("guests", 5);
    expect(heard).toBe(1);
    vars.reset(readBlocks([guests, eggs, lead]), {});
    expect([vars.env().guests, heard]).toEqual([5, 1]);
    // The control itself changed: it stands where the answer says, and the parts hear it.
    vars.reset(readBlocks([{ ...guests, value: 6, max: 12 }, eggs]), {});
    expect([vars.env().guests, heard]).toEqual([6, 2]);
    // Gone, its name goes with it.
    vars.reset(readBlocks([lead]), {});
    expect(vars.env()).toEqual({});
  });
});
