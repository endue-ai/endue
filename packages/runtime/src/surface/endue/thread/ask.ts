/**
 * An endue AI agent's question in its window (ADR 0729), without a DOM: which question waits, how
 * its card is drawn (buttons, a numbered list, toggles, steps, a text field, an approval, a plan),
 * what the person has picked so far, the answer that leaves for `studio.chat.answer`, and the line
 * an answered card folds to. The card asks as endue.ai's does: "Type your own" and "Decide for me"
 * on every question, and the same sentence for "Decide for me", which the model reads.
 */
import type {
  StudioQuestion as QuestionCard,
  StudioMessage,
  StudioQuestionAnswered,
  StudioQuestionOption,
} from "@endue-ai/bridge";
import type { StudioReply } from "../../../bridge/types";
import type { Thread } from "./model";

/** What "Decide for me" sends: endue.ai's sentence, which its model reads as given. */
export const DECIDE =
  "사용자가 판단을 맡겼다. 가장 무난한 쪽으로 진행하고, 무엇을 가정했는지 답에 적어라. 같은 것을 다시 묻지 마라.";

/** A choice of one this short is a row of buttons, as endue.ai draws it. */
const BUTTON_ROW = 3;

/** One step of a card: the question itself, or one step of a wizard. */
export interface Part {
  id?: string;
  text: string;
  options: StudioQuestionOption[];
  recommended?: string;
  multi: boolean;
}

/** What the person has done on one card so far. */
export interface Picks {
  step: number;
  /** The values chosen, per step. */
  chosen: string[][];
  /** The text typed, in the text field or "Type your own". */
  draft: string;
  typing: boolean;
  sending: boolean;
}

export const freshPicks = (): Picks => ({
  step: 0,
  chosen: [],
  draft: "",
  typing: false,
  sending: false,
});

/** The parts of a card, one per step. */
export function parts(q: QuestionCard): Part[] {
  if (q.steps?.length)
    return q.steps.map((s) => ({
      id: s.id,
      text: s.text,
      options: s.options,
      ...(s.recommended ? { recommended: s.recommended } : {}),
      multi: s.multi,
    }));
  return [
    {
      text: q.text,
      options: q.options,
      ...(q.recommended ? { recommended: q.recommended } : {}),
      multi: q.multi,
    },
  ];
}

/** A choice of one with few short options is a row of buttons; any other a numbered list. */
export const asButtons = (p: Part): boolean =>
  !p.multi && p.options.length <= BUTTON_ROW && p.options.every((o) => !o.description);

/** The question that waits for the person: the run's, or the newest unanswered one held. */
export function waiting(t: Thread): { question: QuestionCard; messageId?: string } | undefined {
  if (t.run?.state === "needs" && t.run.question) return { question: t.run.question };
  if (t.run) return undefined;
  const last = t.messages.at(-1);
  if (last?.role === "assistant" && last.question && !last.question.answered)
    return { question: last.question, messageId: last.id };
  return undefined;
}

/** Whether this card can be answered on the desk. */
export const answerable = (q: QuestionCard): boolean => q.kind !== "elsewhere";

type Answer = Omit<StudioReply, "agentId" | "conversationId" | "messageId">;

/** The answer to a choice of one, the run's approval or a plan: one value. */
export const pick = (q: QuestionCard, value: string, always = false): Answer => ({
  correlationId: q.correlationId,
  selected: value,
  ...(always && q.always && value === q.approve ? { always: true } : {}),
});

/** The answer typed in words: a text question's, "Type your own" or "Decide for me". */
export const typed = (q: QuestionCard, words: string): Answer => ({
  correlationId: q.correlationId,
  selected: words,
});

/** The answer of a card in steps, or of a choice of several, from what was chosen. */
export function chosen(q: QuestionCard, p: Picks): Answer | undefined {
  const all = parts(q);
  if (q.steps?.length) {
    if (all.some((_part, i) => !(p.chosen[i]?.length ?? 0))) return undefined;
    return {
      correlationId: q.correlationId,
      selections: all.map((part, i) => {
        const values = p.chosen[i] ?? [];
        return part.multi
          ? { stepId: part.id ?? "", selectedValues: values }
          : { stepId: part.id ?? "", selected: values[0] ?? "" };
      }),
    };
  }
  const values = p.chosen[0] ?? [];
  if (!values.length) return undefined;
  return q.multi
    ? { correlationId: q.correlationId, selectedValues: values }
    : { correlationId: q.correlationId, selected: values[0] ?? "" };
}

/** Pick or unpick `value` in the current step; a choice of one keeps one. */
export function toggle(q: QuestionCard, p: Picks, value: string): Picks {
  const part = parts(q)[p.step];
  const now = p.chosen[p.step] ?? [];
  const next = part?.multi
    ? now.includes(value)
      ? now.filter((v) => v !== value)
      : [...now, value]
    : [value];
  const chosenNow = [...p.chosen];
  chosenNow[p.step] = next;
  return { ...p, chosen: chosenNow };
}

const labelOf = (q: QuestionCard, value: string): string =>
  parts(q)
    .flatMap((part) => part.options)
    .find((o) => o.value === value)?.label ?? value;

/** The words of an answer: the labels chosen, or what was typed; "Decide for me" by name. */
export function answerWords(
  q: QuestionCard,
  a: StudioQuestionAnswered,
  decided: string,
): string | undefined {
  const word = (value: string) => (value === DECIDE ? decided : labelOf(q, value));
  if (a.selected) return word(a.selected);
  if (a.selectedValues?.length) return a.selectedValues.map(word).join(", ");
  if (a.selections?.length)
    return a.selections
      .map((s) => (s.selected ? word(s.selected) : (s.selectedValues ?? []).map(word).join(", ")))
      .join(" · ");
  return undefined;
}

/** The answer as the card folds to once it is sent, before the thread is read again. */
export function answeredBy(a: Answer, at: string): StudioQuestionAnswered {
  return {
    ...(a.selected ? { selected: a.selected } : {}),
    ...(a.selectedValues ? { selectedValues: a.selectedValues } : {}),
    ...(a.selections ? { selections: a.selections } : {}),
    typed: false,
    at,
  };
}

/**
 * The thread once an answer leaves: the question folds where it was asked (the run's, kept as a
 * message with what the run had written; or the message's own), and a new run starts working.
 */
export function afterAnswer(
  t: Thread,
  a: StudioQuestionAnswered,
  messageId: string | undefined,
  at: string,
): Thread {
  const run = t.run;
  let messages: StudioMessage[];
  if (run?.question) {
    const asked: StudioMessage = {
      id: `msg_${run.runId ?? at}_asked`,
      role: "assistant",
      text: run.text,
      createdAt: at,
      ...(run.runId ? { runId: run.runId } : {}),
      ...(run.work ? { work: run.work } : {}),
      question: { ...run.question, answered: a },
    };
    messages = [...t.messages, asked];
  } else
    messages = t.messages.map((m) =>
      m.id === messageId && m.question ? { ...m, question: { ...m.question, answered: a } } : m,
    );
  return { ...t, messages, run: { text: "", state: "working" }, stopped: false };
}
