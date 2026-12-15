/**
 * Her answer before this turn's (#1479), at the top of her turn card (`turn-card.ts`): when a new
 * line begins while her last answer is on screen, that answer stays, apart and muted under
 * "Previous answer" with the line it answered, so the answer still to come is never read as the
 * old one. Two lines of it show, over a hairline; the whole is its title, and what a screen reader
 * reads.
 */
import type { Language } from "@endue-ai/bridge";
import { h } from "../shell/dom";
import { erisText } from "./copy";
import { prose } from "./prose";
import "./turn-before.css";

/** The line a turn took in, and her answer to it. */
export interface Before {
  line: string;
  answer: string;
}

export interface TurnBefore {
  readonly el: HTMLElement;
  /** Show `before` as her previous answer; null hides it. */
  show(before: Before | null): void;
  /** Whether it shows. */
  showing(): boolean;
}

/** `text` as one run of words: the paragraphs and marks of her answer, read in a line. */
function flat(doc: Document, text: string): string {
  return prose(doc, text)
    .map((p) => p.textContent?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
}

export function mountTurnBefore(doc: Document, lang: () => Language): TurnBefore {
  const label = h("span", { class: "turn-before-label" });
  const line = h("span", { class: "turn-before-line" });
  const head = h("p", { class: "turn-before-head" }, label, " ", line);
  const answer = h("p", { class: "turn-before-answer" });
  const el = h("section", { class: "turn-before", hidden: true }, head, answer);
  return {
    el,
    show(before) {
      el.hidden = !before?.answer.trim();
      if (!before || el.hidden) {
        line.textContent = "";
        answer.textContent = "";
        el.removeAttribute("title");
        return;
      }
      const name = erisText(lang(), "turn.before");
      label.textContent = name;
      el.setAttribute("aria-label", name);
      const said = before.line.trim();
      line.textContent = said ? `“${said}”` : "";
      answer.textContent = flat(doc, before.answer);
      el.title = before.answer.trim();
    },
    showing: () => !el.hidden,
  };
}
