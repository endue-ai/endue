// @vitest-environment jsdom
// Her answers' sheets against the shell's (ADR 0894, ADR 0895). In the app's bundle the shell's own
// sheets come after what her answers are drawn with (her place's sheets and the kit's answer
// sheets), on the test page before them: a rule of theirs on an element that is a part of the
// shell's kit too has to hold either way, so it names more than one class.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseRules } from "../../../ui/src/elements/test-css";
import { h } from "../shell/dom";
import { readBlocks } from "./blocks";
import { partWords } from "./copy";
import { exampleOf } from "./parts";
import { renderBlocks } from "./render";

const KIT = [
  "popover",
  "btn",
  "icon-button",
  "desk-chip",
  "desk-check",
  "segmented",
  "segment",
  "menu-item",
];
/** What the place, its windows and their buttons are of the kit (`place.ts`, `float.ts`). */
const PLACE = [
  "popover eris-answers",
  "popover ea-float",
  "btn ea-pill",
  "icon-button ea-fold",
  "icon-button ea-prev",
  "icon-button ea-next",
  "icon-button ea-dot",
  "icon-button ea-float-back",
  "icon-button ea-float-close",
];
const UI = "../../../ui/src";
const SHEETS = [
  "answers.css",
  "parts.css",
  `${UI}/answer.css`,
  `${UI}/answer-figures.css`,
  `${UI}/answer-controls.css`,
];

/** Every element of her place and her parts that is one of the shell's kit too. */
function shared(): Element[] {
  const types = ["steps", "checklist", "choices", "actions", "tabs", "chart", "stepper", "slider"];
  const drawn = renderBlocks(
    readBlocks([
      { type: "stepper", name: "guests", label: "인원", value: 2, min: 1, max: 8 },
      ...types.map((type) => exampleOf(type as "steps")),
    ]),
    {},
    { words: partWords("ko"), locale: "ko-KR", did: () => {}, say: () => {} },
  );
  const parts = drawn.flatMap((part) => [part, ...part.querySelectorAll("*")]);
  return [
    ...PLACE.map((classes) => h("div", { class: classes })),
    ...parts.filter((el) => KIT.some((name) => el.classList.contains(name))),
  ];
}

/** `text` cut at each character of `at` that stands outside brackets. */
function cut(text: string, at: string): string[] {
  const pieces = [""];
  let depth = 0;
  for (const char of text.trim()) {
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth -= 1;
    if (depth === 0 && at.includes(char)) pieces.push("");
    else pieces[pieces.length - 1] += char;
  }
  return pieces.filter(Boolean);
}

/** What outranks another: the classes, attributes and states a selector names, then a tag. */
const weight = (selector: string) => {
  const named = selector
    .replace(/:(is|not|has|where)\(/g, "(")
    .match(/\.[\w-]+|\[[^\]]+\]|(?<!:):(?!:)[\w-]+/g);
  return (
    (named?.length ?? 0) + (cut(selector, " >+~").some((each) => /^[a-z]/.test(each)) ? 0.5 : 0)
  );
};

/** What a selector asks of the element itself, without the states it is in. */
const own = (selector: string) =>
  (cut(selector, " >+~").at(-1) ?? "")
    .replace(/::[\w-]+/g, "")
    .replace(/:[\w-]+(\((?:[^()]|\([^()]*\))*\))?/g, "");

describe("her sheets beside the shell's", () => {
  it("a rule on an element of the shell's kit outranks one class, so no sheet's place decides", () => {
    const ours = shared();
    // Each of the kit's parts is among them: a list that found none would pass everything.
    for (const name of KIT)
      expect(
        ours.some((el) => el.classList.contains(name)),
        name,
      ).toBe(true);
    const weak: string[] = [];
    let held = 0;
    for (const file of SHEETS)
      for (const { selector } of parseRules(readFileSync(join(import.meta.dirname, file), "utf8")))
        for (const one of cut(selector, ",")) {
          const asks = own(one);
          if (!asks || asks === "*" || !ours.some((el) => el.matches(asks))) continue;
          held += 1;
          if (weight(one) <= 1) weak.push(`${file.split("/").at(-1)}: ${one.trim()}`);
        }
    expect(held).toBeGreaterThan(20);
    // What only adds to the kit's element, and sets nothing the kit sets, may stand alone.
    expect(weak).toEqual(["answers.css: .ea-dot::before"]);
  });

  it("a selector's weight is what it names, and its own part leaves the states out", () => {
    const some = [
      ".ea-dot::before",
      ".popover.ea-float",
      '.a[data-x="1"] .b:hover',
      ".desk-stepper button",
      ".a > .desk-chip.desk-chip:has(> :last-child:not(:first-child))",
      '.b [role="tab"][aria-selected="true"]:not(:disabled)',
      ".c :is(svg, desk-icon)",
    ];
    expect(some.map(weight)).toEqual([1, 2, 4, 1.5, 5, 4, 1]);
    expect(some.map(own)).toEqual([
      ".ea-dot",
      ".popover.ea-float",
      ".b",
      "button",
      ".desk-chip.desk-chip",
      '[role="tab"][aria-selected="true"]',
      "",
    ]);
  });
});
