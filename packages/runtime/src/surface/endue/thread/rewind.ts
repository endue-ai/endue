/**
 * Rewind from here in an agent's window (ADR 0751), as endue.ai's: a message's Rewind asks first,
 * saying how many messages go (that one and the ones below it), that they cannot be brought back and
 * drop out of later replies' context, and, when the first is the person's, that their words go back
 * into the composer. Rewind removes them on endue AI and reads the conversation again; a failure
 * says why and the question stays open.
 */

import type { StudioMessage } from "@endue-ai/bridge";
import { failureLine } from "../../../failure";
import type { ShellCtx } from "../../../shell/context";
import { h, render } from "../../../shell/dom";
import type { EndueKey } from "../copy";
import { text } from "../parts";
import type { ThreadControl } from "./controller";

export interface RewindAsk {
  /** The question, over the composer; empty while nothing is asked. */
  el: HTMLElement;
  ask(m: StudioMessage): void;
  /** Another conversation shows: the question closes. */
  reset(): void;
}

/** Why a rewind failed, in endue.ai's words, by the bridge's error code. */
const FAILURES: Record<string, EndueKey> = {
  already_exists: "rewindRunning",
  not_found: "rewindGone",
};

export function rewindAsk(
  ctx: ShellCtx,
  control: ThreadControl,
  refill: (words: string) => void,
): RewindAsk {
  const t = (key: EndueKey, vars?: Record<string, string | number>) => text(ctx, key, vars);
  const el = h("div", { class: "thread-rewind", "data-rewind": "", hidden: true });
  let asking: { m: StudioMessage; count: number } | undefined;
  let busy = false;
  let failure = "";

  async function confirm() {
    const target = asking;
    if (!target || busy) return;
    busy = true;
    failure = "";
    draw();
    try {
      await control.rewind(target.m.id);
      asking = undefined;
      if (target.m.role === "user" && target.m.text) refill(target.m.text);
    } catch (reason) {
      const code = (reason as { code?: unknown } | null)?.code;
      failure = t(FAILURES[typeof code === "string" ? code : ""] ?? "rewindFailed");
      if (code === "not_found") control.select(control.thread().conversationId);
    }
    busy = false;
    draw();
  }

  function draw() {
    el.hidden = !asking;
    render(el, () =>
      asking
        ? [
            h(
              "div",
              {
                class: "thread-callout",
                role: "alertdialog",
                "aria-labelledby": "thread-rewind-title",
                "data-tone": "danger",
              },
              h("p", { class: "thread-rewind-title", id: "thread-rewind-title" }, t("rewindTitle")),
              h(
                "p",
                { class: "thread-callout-body" },
                asking.count === 1
                  ? t("rewindOne")
                  : t("rewindMany", { n: asking.count, below: asking.count - 1 }),
              ),
              h("p", { class: "thread-callout-body" }, t("rewindForever")),
              asking.m.role === "user" && asking.m.text
                ? h("p", { class: "thread-callout-body" }, t("rewindRefills"))
                : null,
              failure ? failureLine({ text: failure }) : null,
              h(
                "div",
                { class: "thread-rewind-actions" },
                h(
                  "button",
                  {
                    class: "btn btn-xs",
                    type: "button",
                    "data-action": "rewind-cancel",
                    "data-first": "",
                    onClick: () => {
                      asking = undefined;
                      failure = "";
                      draw();
                    },
                  },
                  t("inspCancel"),
                ),
                h(
                  "button",
                  {
                    class: "btn btn-xs btn-danger",
                    type: "button",
                    "data-action": "rewind-yes",
                    ...(busy ? { disabled: true } : {}),
                    onClick: () => void confirm(),
                  },
                  t(busy ? "rewindBusy" : "rewindYes"),
                ),
              ),
            ),
          ]
        : [],
    );
  }

  return {
    el,
    ask(m) {
      const messages = control.thread().messages;
      const at = messages.findIndex((x) => x.id === m.id);
      if (at < 0) return;
      asking = { m, count: messages.length - at };
      failure = "";
      draw();
      el.querySelector<HTMLElement>("[data-first]")?.focus();
    },
    reset() {
      asking = undefined;
      failure = "";
      draw();
    },
  };
}
