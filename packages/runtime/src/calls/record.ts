/**
 * A call she made, whole and in words, in the task panel under the task it was for (ADR 0966): every
 * line with who said it, how long it took, and that no sound of it was kept.
 */
import type { Language } from "@endue-ai/bridge";
import { passedRow } from "../friends/passed";
import { type Child, h } from "../shell/dom";
import { callsText } from "./copy";
import { lengthSaid, whoParams } from "./said";
import type { Called } from "./shown";

export function calledPart(lang: Language, { who, lines, ms }: Called): Child {
  const title = callsText(lang, "passed", whoParams(lang, who));
  return h(
    "div",
    { class: "task-part task-passed" },
    h(
      "p",
      { class: "task-part-title" },
      ms === undefined ? title : `${title} · ${lengthSaid(lang, ms)}`,
    ),
    h(
      "ul",
      { class: "task-steps" },
      ...lines.map((line) => passedRow("task-said", line.mine ? "Eris" : who, line.text)),
    ),
    h(
      "ul",
      { class: "task-steps task-told" },
      passedRow("", callsText(lang, "sound"), callsText(lang, "soundNot")),
    ),
  );
}
