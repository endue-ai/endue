import type { StudioChatAskResult } from "@endue-ai/bridge";
import { productText } from "@endue-ai/ui";
import type { StudioQuestion } from "../../bridge/types";
import { type ErrorPanel, failureLine } from "../../failure";
import type { ShellCtx } from "../../shell/context";
import { h } from "../../shell/dom";
import { ASK_ENDUE, type CloudAnswer } from "../../system/endue-commands";
import type { EndueKey } from "./copy";
import { words } from "./inside/words";
import { text } from "./parts";

type Target = Omit<StudioQuestion, "question">;
const unfinished = {
  needsInput: "replyNeedsInput",
  interrupted: "replyInterrupted",
  failed: "replyFailed",
} satisfies Record<Exclude<StudioChatAskResult["state"], "done">, EndueKey>;

/** The draft and the answer belong to this card, including when it is turned over. */
export function cardQuestion(
  ctx: ShellCtx,
  redraw: () => void,
  open: (answer: CloudAnswer) => void,
) {
  let expanded = false;
  let disposed = false;
  let pending = false;
  let draft = "";
  let reply: CloudAnswer | undefined;
  let trouble: ErrorPanel | undefined;

  async function send(target: Target) {
    const question = draft.trim();
    if (pending || !question) return;
    pending = true;
    reply = undefined;
    trouble = undefined;
    redraw();
    try {
      reply = (await ctx.runtime.commands.run(ASK_ENDUE, {
        ...target,
        question,
      })) as CloudAnswer;
      draft = "";
    } catch (error) {
      trouble = { error };
    } finally {
      pending = false;
      if (!disposed) redraw();
    }
  }

  return {
    dispose() {
      disposed = true;
    },
    view(target: Target | undefined) {
      if (!target || !ctx.bridge.studio?.ask) return null;
      if (!expanded)
        return h(
          "button",
          {
            class: "btn",
            type: "button",
            "data-key": "agent-question",
            onClick: () => {
              expanded = true;
              redraw();
            },
          },
          text(ctx, target.spaceId ? "askFrontDesk" : "askAgent"),
        );
      const question = h("textarea", {
        class: "desk-field",
        rows: 3,
        maxLength: 8000,
        required: true,
        disabled: pending,
        "data-key": "agent-question",
        onInput: () => {
          draft = question.value;
        },
      });
      question.value = draft;
      const answer = reply;
      const status = pending
        ? productText(text(ctx, "asking"))
        : answer?.state === "done"
          ? answer.text
          : answer && productText(text(ctx, unfinished[answer.state]));
      return h(
        "form",
        {
          class: "endue-question",
          onSubmit: (event: Event) => {
            event.preventDefault();
            void send(target);
          },
        },
        h("label", { class: "desk-form-field" }, text(ctx, "question"), question),
        h(
          "button",
          { class: "btn btn-primary", type: "submit", disabled: pending },
          text(ctx, "sendQuestion"),
        ),
        status ? h("p", { class: "endue-reply", role: "status" }, status) : null,
        trouble ? failureLine(trouble) : null,
        answer &&
          ctx.bridge.studio?.thread &&
          answer.agentId === target.agentId &&
          answer.spaceId === target.spaceId
          ? h(
              "button",
              {
                class: "btn",
                type: "button",
                "data-action": "continue-conversation",
                onClick: () => open(answer),
              },
              words(ctx, "continue"),
            )
          : null,
      );
    },
  };
}
