/**
 * The work a turn handed to other agents (`desk.eris.delegate`), in the turn's own card: a row per
 * task with the agent's name, how the task stands and, once it ends, its reply or why it did not
 * finish, and the agent's conversation. The rows follow the store, so the card says what the work
 * is now even after her answer ended (it said the tasks were queued). The star marks a task an
 * agent is at; a task that waits for the person or failed says so in words first. Each row leads
 * with the agent's face, the one its moon round her shows (`faces.ts`). A reply keeps its shape:
 * its lists, code and tables read as the agent wrote them (`prose.ts`).
 */
import type { Language } from "@endue-ai/bridge";
import { h, render } from "../shell/dom";
import { erisText } from "./copy";
import { type Helper, helperStateLabel } from "./delegation";
import { prose } from "./prose";
import "./turn-helpers.css";

type Key = Parameters<typeof erisText>[1];

/** How much of a reply the card shows; the conversation has the rest. */
export const SHOWN = 600;

/** `text` cut to `SHOWN` characters, at the end of a line when one ends past half of it. */
function cut(text: string): string {
  const chars = [...text];
  if (chars.length <= SHOWN) return text;
  const head = chars.slice(0, SHOWN).join("");
  const line = head.lastIndexOf("\n");
  return `${line > head.length / 2 ? head.slice(0, line) : head}…`;
}

/**
 * What a row says under its name: the reply, or why the task did not finish; when an agent said
 * nothing of why, the words for that (`key`). Nothing for a task still under way.
 */
export function helperNote(
  row: Pick<Helper, "state" | "text" | "source">,
): { text: string } | { key: "helpers.noReason" | "helpers.needsReply" } | null {
  const text = row.text.trim();
  if (text) return { text: cut(text) };
  if (row.state === "failed" && row.source === "endue") return { key: "helpers.noReason" };
  if (row.state === "needs_input") return { key: "helpers.needsReply" };
  return null;
}

export interface TurnHelpers {
  readonly el: HTMLElement;
  /** Show these tasks; none hides the list. Returns what changed, to be said, or "". */
  show(rows: readonly Helper[]): string;
}

export function mountTurnHelpers(
  lang: () => Language,
  /** Open an endue agent's conversation. */
  open: (url: string, e?: MouseEvent) => void,
  /** The face of the agent a task went to; none leaves the row without one. */
  face?: (row: Helper) => Node,
): TurnHelpers {
  const tr = (key: Key) => erisText(lang(), key);
  const el = h("ul", { class: "turn-helpers", hidden: true });
  let said = "";
  /** The agent's reply as prose, keeping its lists, code and tables; the desk's own words as a line. */
  const note = (row: Helper) => {
    const n = helperNote(row);
    if (!n) return null;
    if ("key" in n) return h("p", { class: "turn-helper-note" }, tr(n.key));
    return h("div", { class: "turn-helper-note eris-prose" }, prose(document, n.text));
  };
  return {
    el,
    show(rows) {
      el.setAttribute("aria-label", tr("turn.helpers"));
      el.hidden = rows.length === 0;
      render(el, () =>
        rows.map((row) => {
          const state = tr(helperStateLabel(row.state));
          const words = note(row);
          const url = row.conversationUrl;
          return h(
            "li",
            { class: "turn-helper", "data-job": row.id, "data-state": row.state },
            h("span", { class: "turn-mark", "aria-hidden": "true" }),
            face ? face(row) : h("span", { class: "turn-helper-noface", "aria-hidden": "true" }),
            h(
              "span",
              { class: "turn-helper-head" },
              h("strong", {}, row.name),
              h("span", { class: "turn-helper-state" }, state),
            ),
            words,
            url
              ? h(
                  "button",
                  {
                    class: "btn btn-xs turn-row-act",
                    type: "button",
                    "data-act": "conversation",
                    onClick: (e: MouseEvent) => open(url, e),
                  },
                  tr("turn.conversation"),
                )
              : null,
          );
        }),
      );
      const now = rows.map((row) => `${row.name}: ${tr(helperStateLabel(row.state))}`).join(". ");
      if (now === said) return "";
      said = now;
      return now;
    },
  };
}
