/**
 * What she and a friend's Eris said to each other, in the task panel under the task it was for
 * (ADR 0963): every line with who said it, and then what was told and what never is.
 */
import type { Language } from "@endue-ai/bridge";
import { type Child, h } from "../shell/dom";
import { friendsText } from "./copy";
import type { Passed } from "./shown";

/** One line of a talk she had for the person: who said it, and what (`calls/record.ts` too). */
export const passedRow = (cls: string, name: string, words: string): Child =>
  h(
    "li",
    { class: `task-step ${cls}` },
    h(
      "span",
      { class: "task-step-text" },
      h("span", { class: "task-step-name" }, name),
      h("span", { class: "task-step-say" }, words),
    ),
  );

export function passedPart(lang: Language, { name, what, lines }: Passed): Child {
  const mine = friendsText(lang, "who.mine");
  const theirs = friendsText(lang, "who.theirs", { name });
  const slot = friendsText(lang, `slot.${what}`);
  return h(
    "div",
    { class: "task-part task-passed" },
    h("p", { class: "task-part-title" }, friendsText(lang, "passed", { name })),
    h(
      "ul",
      { class: "task-steps" },
      ...lines.map((line) => passedRow("task-said", line.mine ? mine : theirs, line.text)),
    ),
    h(
      "ul",
      { class: "task-steps task-told" },
      passedRow("", friendsText(lang, "shared"), friendsText(lang, "shared.what", { slot })),
      passedRow("", friendsText(lang, "kept"), friendsText(lang, "kept.what")),
    ),
  );
}
