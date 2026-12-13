/**
 * The card of an endue AI agent's question in its window (ADR 0729), as endue.ai draws it: a row
 * of buttons for a short choice of one, a numbered list otherwise (the recommended one marked), toggles
 * and Send for a choice of several, one step at a time with Back, a text field, an approval with its
 * two answers (and "Always allow for this agent" when offered), and a plan's lines. Every question
 * but an approval offers "Type your own" and "Decide for me". An answered card folds to its question
 * and the answer. On the desk's kit: one filled button per card, the chosen row on the hover surface.
 */
import type { StudioQuestion as QuestionCard, StudioQuestionOption } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import { text } from "../parts";
import {
  answerWords,
  asButtons,
  chosen,
  DECIDE,
  type Part,
  type Picks,
  parts,
  pick,
  toggle,
  typed,
} from "./ask";
import "./ask.css";

export type AskAnswer = ReturnType<typeof pick>;

export interface AskOptions {
  picks(correlationId: string): Picks;
  set(correlationId: string, picks: Picks): void;
  /** Keep what is typed without drawing the card again, so the caret stays where it is. */
  keep(correlationId: string, picks: Picks): void;
  /** Send the answer; `messageId` names the message that asked, when it was not the run in flight. */
  answer(answer: AskAnswer, messageId?: string): void;
  /** Why the last answer did not leave, if it did not. */
  failure(): string;
}

function button(label: string, attrs: Record<string, unknown>, primary = false): HTMLElement {
  return h(
    "button",
    { class: `btn btn-xs${primary ? " btn-primary" : ""}`, type: "button", ...attrs },
    label,
  );
}

function optionRow(
  ctx: ShellCtx,
  key: string,
  o: StudioQuestionOption,
  n: number,
  part: Part,
  picked: boolean,
  onPick: () => void,
): HTMLElement {
  return h(
    "li",
    {},
    h(
      "button",
      {
        class: "menu-item ask-option",
        type: "button",
        "data-key": `${key}-${o.value}`,
        "data-value": o.value,
        ...(part.multi ? { "aria-pressed": picked ? "true" : "false" } : {}),
        "data-picked": picked ? "true" : "false",
        onClick: onPick,
      },
      h("span", { class: "ask-number", "aria-hidden": "true" }, String(n + 1)),
      h(
        "span",
        { class: "ask-option-text" },
        h("span", { class: "ask-option-label" }, o.label),
        o.description ? h("span", { class: "ask-option-desc" }, o.description) : null,
      ),
      part.recommended === o.value
        ? h("span", { class: "tag ask-recommended" }, text(ctx, "askRecommended"))
        : null,
    ),
  );
}

/** "Type your own": a field and Send, open once asked for. */
function ownField(
  ctx: ShellCtx,
  q: QuestionCard,
  p: Picks,
  o: AskOptions,
  send: (a: AskAnswer) => void,
  placeholder: string,
): HTMLElement {
  const key = `ask-own-${q.correlationId}`;
  const field = h("textarea", {
    class: "input ask-field",
    rows: 2,
    "data-key": key,
    "aria-label": placeholder,
    placeholder,
    onInput: (e: Event) =>
      o.keep(q.correlationId, {
        ...o.picks(q.correlationId),
        draft: (e.target as HTMLTextAreaElement).value,
      }),
  }) as HTMLTextAreaElement;
  field.value = p.draft;
  return h(
    "div",
    { class: "ask-own" },
    field,
    button(
      text(ctx, "askSend"),
      {
        "data-action": "ask-send-own",
        disabled: p.sending,
        onClick: () => {
          const words = o.picks(q.correlationId).draft.trim();
          if (words) send(typed(q, words));
        },
      },
      true,
    ),
  );
}

/** The card of a question that waits for the person. */
export function askCard(
  ctx: ShellCtx,
  q: QuestionCard,
  o: AskOptions,
  messageId?: string,
): HTMLElement {
  const p = o.picks(q.correlationId);
  const all = parts(q);
  const part = all[Math.min(p.step, all.length - 1)] as Part;
  const send = (a: AskAnswer) => {
    if (p.sending) return;
    o.set(q.correlationId, { ...p, sending: true });
    o.answer(a, messageId);
  };
  const stepped = all.length > 1;
  const last = p.step >= all.length - 1;
  const advance = (next: Picks) => {
    if (!last) return o.set(q.correlationId, { ...next, step: next.step + 1 });
    const a = chosen(q, next);
    if (a) send(a);
  };
  const body: Child[] = [];
  if (q.kind === "text") {
    body.push(
      ownField(
        ctx,
        q,
        { ...p, typing: true },
        o,
        send,
        q.placeholder ?? text(ctx, "askTextPlaceholder"),
      ),
    );
  } else if (q.kind === "approval") {
    const options = q.options.filter((x) => x.value === q.approve || x.value === q.safe);
    const label = (value: string | undefined) =>
      options.find((x) => x.value === value)?.label ?? value ?? "";
    body.push(
      h(
        "div",
        { class: "ask-buttons", role: "group" },
        button(label(q.approve), {
          "data-action": "ask-approve",
          disabled: p.sending,
          onClick: () => send(pick(q, q.approve ?? "")),
        }),
        q.always
          ? button(text(ctx, "askAlways"), {
              "data-action": "ask-always",
              title: text(ctx, "askAlwaysHint"),
              disabled: p.sending,
              onClick: () => send(pick(q, q.approve ?? "", true)),
            })
          : null,
        h("span", { class: "ask-spacer" }),
        button(
          label(q.safe),
          {
            "data-action": "ask-safe",
            disabled: p.sending,
            onClick: () => send(pick(q, q.safe ?? "")),
          },
          true,
        ),
      ),
    );
  } else {
    if (q.kind === "plan" && q.plan)
      body.push(
        h(
          "div",
          { class: "ask-plan" },
          h("p", { class: "ask-plan-goal" }, q.plan.goal),
          h(
            "ol",
            { class: "ask-plan-steps", "aria-label": text(ctx, "askPlanSteps") },
            q.plan.steps.map((s) =>
              h(
                "li",
                {},
                h("span", {}, s.title),
                s.detail ? h("span", { class: "ask-option-desc" }, s.detail) : null,
              ),
            ),
          ),
          q.plan.note ? h("p", { class: "ask-why" }, q.plan.note) : null,
        ),
      );
    const now = p.chosen[p.step] ?? [];
    if (asButtons(part) && !stepped)
      body.push(
        h(
          "div",
          { class: "ask-buttons", role: "group" },
          part.options.map((x) =>
            button(
              x.label,
              {
                "data-action": "ask-pick",
                "data-value": x.value,
                disabled: p.sending,
                onClick: () => send(pick(q, x.value)),
              },
              part.recommended === x.value,
            ),
          ),
        ),
      );
    else
      body.push(
        h(
          "ol",
          { class: "ask-options", role: "group" },
          part.options.map((x, i) =>
            optionRow(
              ctx,
              `ask-${q.correlationId}-${p.step}`,
              x,
              i,
              part,
              now.includes(x.value),
              () => {
                const next = toggle(q, p, x.value);
                if (part.multi) o.set(q.correlationId, next);
                else advance(next);
              },
            ),
          ),
        ),
      );
    const foot: Child[] = [];
    if (stepped && p.step > 0)
      foot.push(
        button(text(ctx, "askBack"), {
          "data-action": "ask-back",
          onClick: () => o.set(q.correlationId, { ...p, step: p.step - 1 }),
        }),
      );
    foot.push(
      button(text(ctx, "askTypeOwn"), {
        "data-action": "ask-type-own",
        "aria-expanded": p.typing ? "true" : "false",
        onClick: () => o.set(q.correlationId, { ...p, typing: !p.typing }),
      }),
      button(text(ctx, "askDecide"), {
        "data-action": "ask-decide",
        disabled: p.sending,
        onClick: () => send(typed(q, DECIDE)),
      }),
      h("span", { class: "ask-spacer" }),
    );
    if (part.multi)
      foot.push(
        button(
          text(ctx, last ? "askSend" : "askNext"),
          {
            "data-action": last ? "ask-send" : "ask-next",
            disabled: p.sending || !now.length,
            onClick: () => advance(p),
          },
          true,
        ),
      );
    body.push(h("div", { class: "ask-foot" }, foot));
    if (p.typing) body.push(ownField(ctx, q, p, o, send, text(ctx, "askOwnPlaceholder")));
  }
  const failure = o.failure();
  return h(
    "section",
    {
      class: "ask-card",
      "data-question": q.kind,
      "data-correlation": q.correlationId,
      "aria-busy": p.sending ? "true" : "false",
    },
    h(
      "header",
      { class: "ask-head" },
      stepped
        ? h(
            "span",
            { class: "ask-step" },
            text(ctx, "askStep", { n: p.step + 1, total: all.length }),
          )
        : null,
      h("p", { class: "ask-question" }, stepped ? part.text : q.text),
    ),
    q.why && !stepped ? h("p", { class: "ask-why" }, q.why) : null,
    ...body,
    p.sending ? h("p", { class: "ask-status", role: "status" }, text(ctx, "askSending")) : null,
    failure && !p.sending
      ? h("p", { class: "ask-failed", role: "alert" }, text(ctx, "askFailed", { message: failure }))
      : null,
  );
}

/** An answered card: its question and the answer, or that it was answered in the composer. */
export function askAnswered(ctx: ShellCtx, q: QuestionCard): HTMLElement {
  const a = q.answered;
  const words = a && !a.typed ? answerWords(q, a, text(ctx, "askDecide")) : undefined;
  return h(
    "div",
    { class: "ask-card is-answered", "data-question": q.kind, "data-answered": "true" },
    h("p", { class: "ask-question" }, q.text),
    h(
      "p",
      { class: "ask-answer" },
      h("span", { class: "ask-answer-label" }, text(ctx, a?.typed ? "askTyped" : "askAnswered")),
      words ? h("span", { class: "ask-answer-words" }, words) : null,
    ),
  );
}
