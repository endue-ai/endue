import type { StudioQuestion } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import {
  afterAnswer,
  answeredBy,
  answerWords,
  asButtons,
  chosen,
  DECIDE,
  freshPicks,
  type Part,
  parts,
  pick,
  toggle,
  waiting,
} from "./ask";
import { emptyThread, type Thread } from "./model";

const choice: StudioQuestion = {
  correlationId: "call_1",
  kind: "choice",
  text: "Which time?",
  options: [
    { value: "14", label: "2 pm" },
    { value: "16", label: "4 pm" },
  ],
  recommended: "14",
  multi: false,
  always: false,
};

const steps: StudioQuestion = {
  correlationId: "call_2",
  kind: "choice",
  text: "How should it look?",
  options: [],
  multi: false,
  always: false,
  steps: [
    {
      id: "length",
      text: "How long?",
      options: [
        { value: "short", label: "Short" },
        { value: "long", label: "Long" },
      ],
      multi: false,
    },
    {
      id: "parts",
      text: "Which parts?",
      options: [
        { value: "sales", label: "Sales" },
        { value: "costs", label: "Costs" },
      ],
      multi: true,
    },
  ],
};

const approval: StudioQuestion = {
  correlationId: "call_3",
  kind: "approval",
  text: "Send the invitation?",
  options: [
    { value: "approve", label: "Send" },
    { value: "cancel", label: "Cancel" },
  ],
  multi: false,
  approve: "approve",
  safe: "cancel",
  always: true,
};

const part = (q: StudioQuestion, i = 0) => parts(q)[i] as Part;

describe("an endue agent's question (ADR 0729)", () => {
  it("a short choice of one is a row of buttons; a described or long one a list", () => {
    expect(asButtons(part(choice))).toBe(true);
    const described = { ...choice, options: [{ value: "a", label: "A", description: "Why" }] };
    expect(asButtons(part(described))).toBe(false);
    expect(asButtons(part(steps, 1))).toBe(false);
  });

  it("a choice in steps answers every step at once, several values where the step takes several", () => {
    let p = freshPicks();
    expect(chosen(steps, p)).toBeUndefined();
    p = { ...toggle(steps, p, "short"), step: 1 };
    p = toggle(steps, p, "sales");
    p = toggle(steps, p, "costs");
    p = toggle(steps, p, "sales");
    expect(chosen(steps, p)).toEqual({
      correlationId: "call_2",
      selections: [
        { stepId: "length", selected: "short" },
        { stepId: "parts", selectedValues: ["costs"] },
      ],
    });
  });

  it("only an approval's go-ahead is kept for the agent, and only when it is offered", () => {
    expect(pick(approval, "approve", true)).toEqual({
      correlationId: "call_3",
      selected: "approve",
      always: true,
    });
    expect(pick(approval, "cancel", true)).toEqual({ correlationId: "call_3", selected: "cancel" });
    expect(pick({ ...approval, always: false }, "approve", true)).toEqual({
      correlationId: "call_3",
      selected: "approve",
    });
  });

  it("an answer reads as its labels, and Decide for me by its name", () => {
    expect(answerWords(choice, { selected: "16", typed: false }, "Decide for me")).toBe("4 pm");
    expect(answerWords(choice, { selected: DECIDE, typed: false }, "Decide for me")).toBe(
      "Decide for me",
    );
    expect(
      answerWords(
        steps,
        {
          selections: [
            { stepId: "length", selected: "long" },
            { stepId: "parts", selectedValues: ["sales", "costs"] },
          ],
          typed: false,
        },
        "",
      ),
    ).toBe("Long · Sales, Costs");
  });

  it("the question that waits is the run's, or the newest unanswered one held", () => {
    const held: Thread = {
      ...emptyThread("cnv_1"),
      reading: false,
      messages: [
        { id: "m1", role: "user", text: "Book it", createdAt: "2026-12-13T09:00:00Z" },
        {
          id: "m2",
          role: "assistant",
          text: "",
          createdAt: "2026-12-13T09:00:01Z",
          question: choice,
        },
      ],
    };
    expect(waiting(held)).toEqual({ question: choice, messageId: "m2" });
    const answered = {
      ...held,
      messages: held.messages.map((m) =>
        m.question ? { ...m, question: { ...choice, answered: { typed: true } } } : m,
      ),
    };
    expect(waiting(answered)).toBeUndefined();
    const live: Thread = { ...held, run: { text: "", state: "needs", question: approval } };
    expect(waiting(live)).toEqual({ question: approval });
  });

  it("once answered, the run's question folds into the thread and a new run works", () => {
    const live: Thread = {
      ...emptyThread("cnv_1"),
      reading: false,
      run: { runId: "run_1", text: "Before I send it:", state: "needs", question: approval },
    };
    const a = answeredBy(pick(approval, "approve"), "2026-12-13T09:01:00Z");
    const next = afterAnswer(live, a, undefined, "2026-12-13T09:01:00Z");
    expect(next.run).toEqual({ text: "", state: "working" });
    const folded = next.messages.at(-1);
    expect(folded?.text).toBe("Before I send it:");
    expect(folded?.question?.answered?.selected).toBe("approve");
  });
});
