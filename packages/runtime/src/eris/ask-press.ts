/**
 * Her question answered by a press on her island (ADR 0920): while a question of hers waits in front
 * and takes a yes or a no, the island shows "Allow" and "Don't allow" under it, so the person answers
 * without saying or typing it. A press is the answer typed for them: the island sends the words her
 * queue reads as that answer (her yes word, or a tier 3 question's number, or her no word), so it goes
 * the way a typed answer goes (`answerAsk`, ADR 0621) and nothing else decides what it allows. The
 * press names the question it answers: one that left the front meanwhile is answered by nothing.
 * Agents cannot press it: the island is the desk's own window (ADR 0476). The talk line's question
 * card shows the same buttons and "later" (`pressAnswers`, ADR 0921); a yes already covers the rest
 * of the conversation, never longer, so no button says "for this conversation" (ADR 0941). A
 * question that says how the island shows it (`Ask.island`, ADR 0951) has its own words on the
 * buttons, the things it is about, and its countdown in place of the question. One that takes the
 * person's own words may offer some (`AskIsland.choices`, ADR 0966): a press gives those words.
 */
import type { Language } from "@endue-ai/bridge";
import type { Asks } from "./asks";
import { erisText } from "./copy";
import type { HudAnswers, HudCountdown, HudFact } from "./hud-view";

type Front = Pick<Asks, "asked">;

/** Her question in front as the island shows it. */
export interface AskedView {
  answers?: HudAnswers;
  /** The words offered for a question that takes the person's own. */
  choices?: string[];
  line: string;
  /** Shown in place of the ring's word and of what her turn says; only a question of its own kind. */
  state?: string;
  facts?: HudFact[];
  countdown?: HudCountdown;
}

/**
 * The question in front as the island shows it, with its number when it takes one, and the buttons
 * that answer it; none for a question that takes the person's own words.
 */
export function askButtons(asks: Front, lang: Language): AskedView | undefined {
  const front = asks.asked();
  if (!front) return undefined;
  const { ask, code, pausing, countdown } = front;
  const { island } = ask;
  const state = typeof island?.state === "function" ? island.state() : island?.state;
  if (ask.reply)
    return island?.choices
      ? { choices: island.choices, line: island.line ?? ask.line, ...(state ? { state } : {}) }
      : undefined;
  if (island) {
    const counting = pausing ? island.counting : undefined;
    if (counting)
      return {
        answers: { id: ask.id, no: counting.stop },
        line: "",
        state: counting.state,
        ...(countdown ? { countdown } : {}),
      };
    return {
      answers: {
        id: ask.id,
        yes: island.yes ?? erisText(lang, "ask.press.yes"),
        no: island.no ?? erisText(lang, "ask.press.no"),
      },
      line: island.line ?? ask.line,
      ...(state ? { state } : {}),
      ...(island.facts?.length ? { facts: island.facts } : {}),
    };
  }
  const line = ask.whole?.line ?? ask.line;
  return {
    answers: {
      id: ask.id,
      yes: erisText(lang, "ask.press.yes"),
      no: erisText(lang, "ask.press.no"),
      ...(code ? { code } : {}),
    },
    line: code ? `${line} ${erisText(lang, "ask.code", { code })}` : line,
  };
}

/** What a press on `id`'s button types for the person: undefined once `id` is not in front. */
export function pressedLine(
  asks: Front,
  id: string,
  yes: boolean,
  lang: Language,
): string | undefined {
  return answerLine(asks, id, yes ? "yes" : "no", lang);
}

/** The answer the choice numbered `n` (from 1) of the question in front gives, when it offers any. */
export function choiceLine(asks: Front, n: number): string | undefined {
  const front = asks.asked();
  return front?.ask.reply ? front.ask.island?.choices?.[n - 1] : undefined;
}

/** The answers a press gives: allow, don't allow, later, or the choice of that number (from 1). */
export type PressAnswer = "yes" | "no" | "later" | number;

/** The buttons that answer the question in front, in order: none for one that takes words. */
export function pressAnswers(
  asks: Front,
  lang: Language,
): { id: string; answers: { answer: PressAnswer; label: string }[] } | undefined {
  const front = asks.asked();
  if (!front) return undefined;
  const { island, id, reply } = front.ask;
  if (reply) {
    const offered = island?.choices?.map((label, i) => ({ answer: i + 1, label }));
    return offered?.length ? { id, answers: offered } : undefined;
  }
  const answers: { answer: PressAnswer; label: string }[] = [
    { answer: "yes", label: island?.yes ?? erisText(lang, "ask.press.yes") },
    { answer: "no", label: island?.no ?? erisText(lang, "ask.press.no") },
    { answer: "later", label: erisText(lang, "ask.hint.later") },
  ];
  return { id, answers };
}

/** What a press of `answer` on `id`'s question types: undefined once `id` is not in front. */
export function answerLine(
  asks: Front,
  id: string,
  answer: PressAnswer,
  lang: Language,
): string | undefined {
  const front = asks.asked();
  if (!front || front.ask.id !== id) return undefined;
  if (typeof answer === "number") return choiceLine(asks, answer);
  if (front.ask.reply) return undefined;
  if (answer === "yes") return front.code ? String(front.code) : erisText(lang, "ask.hint.yes");
  return erisText(lang, `ask.hint.${answer}`);
}
