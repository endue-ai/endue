/**
 * Her question on the talk line (ADR 0621, ADR 0725): while a question of hers waits for the
 * person, the talk line is where it is answered. Over the line sits "Eris asks", the question, its
 * number when it takes one, and the answers she reads (yes, no, for this conversation where the call
 * offers it, later), so it stays in sight however long it waits, while her caption and the HUD move
 * on. The line's field says to answer by saying or typing it; the answer itself goes through her
 * question queue as any line does (`answerAsk`), so nothing here answers on a press.
 */
import { type Ask, asksFor } from "../eris/asks";
import { erisText } from "../eris/copy";
import type { ShellCtx } from "./context";
import { h } from "./dom";

type Key = Parameters<typeof erisText>[1];

/** The answers a question reads, in the order the line names them. */
export function askHints(ask: Ask, code: number | undefined): { key: Key; code?: number }[] {
  if (ask.reply) return [{ key: "ask.hint.reply" }];
  if (ask.tier === 3 && code)
    return [{ key: "ask.hint.number", code }, { key: "ask.hint.no" }, { key: "ask.hint.later" }];
  return [
    { key: "ask.hint.yes" },
    { key: "ask.hint.no" },
    ...(ask.conversation ? [{ key: "ask.hint.conversation" as const }] : []),
    { key: "ask.hint.later" },
  ];
}

export interface TalkAsk {
  el: HTMLElement;
  /** Whether a question is in front now, after drawing it. */
  draw(): boolean;
  dispose(): void;
}

/** Mount the question over the talk line; `changed` runs when the question in front changes. */
export function talkAsk(ctx: ShellCtx, changed: () => void): TalkAsk {
  const asks = asksFor(ctx.store);
  const heading = h("span", { class: "talk-ask-heading" });
  const line = h("p", { class: "talk-ask-line" });
  const hints = h("p", { class: "talk-ask-hints" });
  const el = h(
    "div",
    { class: "talk-ask", role: "status", "aria-live": "polite", hidden: true },
    heading,
    line,
    hints,
  );
  let shown = "";
  const draw = (): boolean => {
    const front = asks.asked();
    const lang = ctx.store.get().lang;
    if (!front) {
      el.hidden = true;
      shown = "";
      return false;
    }
    const { ask, code } = front;
    const more = asks.list().length - 1;
    const words = [
      ask.line,
      code ? erisText(lang, "ask.code", { code }) : "",
      more > 0 ? erisText(lang, "ask.more", { count: more }) : "",
    ]
      .filter(Boolean)
      .join(" ");
    const said = askHints(ask, code)
      .map(({ key, code: n }) => erisText(lang, key, n ? { code: n } : undefined))
      .join(" · ");
    const key = `${lang}\n${words}\n${said}`;
    el.hidden = false;
    if (key === shown) return true;
    shown = key;
    heading.textContent = erisText(lang, "ask.heading");
    line.textContent = words;
    hints.textContent = said;
    return true;
  };
  const off = asks.onFront(changed);
  return {
    el,
    draw,
    dispose: () => {
      off();
      el.remove();
    },
  };
}
