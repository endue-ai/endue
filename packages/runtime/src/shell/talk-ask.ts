/**
 * Her question on the talk line (ADR 0621, ADR 0725): while a question of hers waits for the
 * person, the talk line is where it is answered. Over the line sits "Eris asks", the question, its
 * number when it takes one, and the answers she reads (yes, no, later: one yes, ADR 0941), so it
 * stays in sight however long it waits, while her caption and the HUD move on. A command too long
 * to say is under the question whole (ADR 0892), and what it is about as names and values, as on
 * her island (ADR 0951). The line's field says to answer by saying or
 * typing it. Under a question that takes a yes or a no sit its buttons, Allow first (ADR 0921): a
 * press types that answer for the person, so it goes through her question queue as any line does
 * (`answerAsk`) and is held to the same rules; a question that takes the person's own words keeps
 * its hint.
 */
import { answerLine, type PressAnswer, pressAnswers } from "../eris/ask-press";
import { type Ask, asksFor } from "../eris/asks";
import { erisText } from "../eris/copy";
import { typeLine } from "../eris/lines";
import { workText } from "../work/copy";
import type { ShellCtx } from "./context";
import { h } from "./dom";

type Key = Parameters<typeof erisText>[1];

/** The answers a question reads, in the order the line names them. */
export function askHints(ask: Ask, code: number | undefined): { key: Key; code?: number }[] {
  if (ask.reply) return [{ key: "ask.hint.reply" }];
  if (ask.tier === 3 && code)
    return [{ key: "ask.hint.number", code }, { key: "ask.hint.no" }, { key: "ask.hint.later" }];
  return [{ key: "ask.hint.yes" }, { key: "ask.hint.no" }, { key: "ask.hint.later" }];
}

export interface TalkAsk {
  el: HTMLElement;
  /** Whether a question is in front now, after drawing it. */
  draw(): boolean;
  dispose(): void;
}

/**
 * Mount the question over the talk line; `changed` runs when the question in front changes, and
 * `type` takes the line a press types for the person.
 */
export function talkAsk(
  ctx: ShellCtx,
  changed: () => void,
  type: (text: string) => Promise<unknown> = (text) => typeLine(ctx.store, text),
): TalkAsk {
  const asks = asksFor(ctx.store);
  const heading = h("span", { class: "talk-ask-heading" });
  const line = h("p", { class: "talk-ask-line" });
  const whole = h("pre", {
    class: "desk-code is-wrap talk-ask-whole",
    tabindex: "0",
    role: "group",
    hidden: true,
  });
  const facts = h("dl", { class: "talk-ask-facts", hidden: true });
  const hints = h("p", { class: "talk-ask-hints" });
  const reply = h("div", { class: "talk-ask-reply", role: "group", hidden: true });
  /** A press types its answer once: the buttons wait for the next question. */
  const press = (id: string, answer: PressAnswer) => {
    const text = answerLine(asks, id, answer, ctx.store.get().lang);
    if (!text) return;
    for (const b of reply.querySelectorAll("button")) b.disabled = true;
    void type(text).catch(() => {});
  };
  const el = h(
    "div",
    { class: "talk-ask", role: "status", "aria-live": "polite", hidden: true },
    heading,
    line,
    whole,
    facts,
    hints,
    reply,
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
      ask.whole?.line ?? ask.line,
      code ? erisText(lang, "ask.code", { code }) : "",
      more > 0 ? erisText(lang, "ask.more", { count: more }) : "",
    ]
      .filter(Boolean)
      .join(" ");
    const said = askHints(ask, code)
      .map(({ key, code: n }) => erisText(lang, key, n ? { code: n } : undefined))
      .join(" · ");
    const buttons = pressAnswers(asks, lang);
    const about = ask.island?.facts ?? [];
    const key = [lang, ask.id, words, said, ask.whole?.text, JSON.stringify(about)].join("\n");
    el.hidden = false;
    if (key === shown) return true;
    shown = key;
    heading.textContent = erisText(lang, "ask.heading");
    line.textContent = words;
    whole.textContent = ask.whole?.text ?? "";
    whole.hidden = ask.whole === undefined;
    whole.setAttribute("aria-label", workText(lang, "ask.whole"));
    facts.hidden = about.length === 0;
    facts.replaceChildren(
      ...about.map(({ label, value }) =>
        h("div", {}, h("dt", {}, label), ...(value ? [h("dd", {}, value)] : [])),
      ),
    );
    hints.textContent = said;
    // Buttons in place of the words they type; a question that takes words keeps its hint.
    hints.hidden = buttons !== undefined;
    reply.hidden = buttons === undefined;
    reply.setAttribute("aria-label", erisText(lang, "ask.press.label"));
    reply.replaceChildren(
      ...(buttons?.answers ?? []).map(({ answer, label }, n) => {
        const b = h(
          "button",
          {
            class: "btn btn-outline",
            type: "button",
            "data-answer": answer,
            onClick: () => press(buttons?.id ?? "", answer),
          },
          label,
        );
        // Allow leads, as the one primary of the group.
        if (n === 0) b.classList.replace("btn-outline", "btn-primary");
        return b;
      }),
    );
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
