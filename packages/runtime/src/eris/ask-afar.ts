/**
 * An answer the person gives her question where they are, not at the desk (ADR 0646, ADR 0960): on a
 * phone page or in their messenger chat. One rule for both: the number of a question that cannot be
 * taken back approves that one and a word never does, "later" puts the front one off, a task's input
 * takes the line, and every other question takes the card's spoken answers (ADR 0623). Pure: whoever
 * reads it runs it.
 */
import type { Language } from "@endue-ai/bridge";
import { readAnswer } from "./ask-answer";
import type { Ask } from "./asks";

export type Afar =
  | { kind: "yes" | "conversation" | "no" | "later"; ask: Ask }
  /** `reply`: a task's input. `change`: her own call denied, and the line goes on to her. */
  | { kind: "reply" | "change"; ask: Ask; line: string }
  | { kind: "again"; ask: Ask; why: "unclear" | "number" | "wrong" };

/**
 * What `line` answers of the questions `waiting` there, the front first; `codeOf` is the number a
 * tier 3 one shows there. Undefined when it answers none: the line goes on to Eris.
 */
export function readAfar(
  line: string,
  lang: Language,
  waiting: readonly Ask[],
  codeOf: (ask: Ask) => number,
): Afar | undefined {
  const front = waiting[0];
  if (!front) return undefined;
  const reading = readAnswer(line, lang);
  if (reading?.kind === "number") {
    const numbered = waiting.filter((a) => a.tier === 3);
    const hit = numbered.find((a) => codeOf(a) === reading.n);
    if (hit) return { kind: "yes", ask: hit };
    return numbered[0] && { kind: "again", ask: numbered[0], why: "wrong" };
  }
  if (reading?.kind === "later") return { kind: "later", ask: front };
  if (front.reply) {
    const said = line.trim();
    return said ? { kind: "reply", ask: front, line: said } : undefined;
  }
  switch (reading?.kind) {
    case "yes":
    case "all":
    case "conversation":
      if (front.tier === 3) return { kind: "again", ask: front, why: "number" };
      if (reading.kind === "conversation" && front.conversation)
        return { kind: "conversation", ask: front };
      return { kind: "yes", ask: front };
    case "no":
      // Her own call, with more said: denied, and the line goes on to her as her next line.
      if (reading.line && front.change) return { kind: "change", ask: front, line: reading.line };
      return { kind: "no", ask: front };
    case "unclear":
      return { kind: "again", ask: front, why: "unclear" };
    default:
      return undefined;
  }
}
