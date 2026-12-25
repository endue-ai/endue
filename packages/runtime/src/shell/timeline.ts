/** What was done, by whom and when, in the kit's timeline (`.desk-timeline`, ADR 0957). */
import { initials, timeOf } from "@endue-ai/ui";
import { type Child, h } from "./dom";
import { icon } from "./icons";

export interface Happening {
  /** One sentence with its subject; a button where it leads on. */
  text: Child;
  /** What else is known of it, in a line under the sentence. */
  sub?: Child;
  at: string;
  /** How it went, for its mark. Left out, the mark is `who`'s, or a clock. */
  went?: "done" | "failed" | "working" | undefined;
  who?: { name: string; agent: boolean };
}

/** The sentence of a row that leads on, as a button. */
export const leads = (text: string, attributes: Record<string, string>, open: () => void) =>
  h("button", { class: "desk-timeline-open", type: "button", ...attributes, onClick: open }, text);

function mark({ went, who }: Happening): Child {
  if (went === "working") return h("span", { class: "desk-star is-small" });
  if (went) return icon(went === "done" ? "check" : "alert", 16);
  if (!who) return icon("clock", 16);
  const shape = who.agent ? " is-agent" : "";
  return h("span", { class: `desk-avatar is-xs${shape}` }, initials(who.name, 1));
}

/** The rows, in the order given. A time that cannot be read is shown as it was written. */
export function timeline(rows: readonly Happening[], lang: string, now = Date.now()): HTMLElement {
  return h(
    "ol",
    { class: "desk-timeline" },
    rows.map((row) => {
      const at = timeOf(row.at, now, lang);
      const state = row.went === "done" || row.went === "failed" ? ` is-${row.went}` : "";
      return h(
        "li",
        { class: `desk-timeline-row${state}` },
        h("span", { class: "desk-timeline-mark", "aria-hidden": "true" }, mark(row)),
        h(
          "div",
          { class: "desk-timeline-text" },
          row.text,
          row.sub ? h("div", { class: "desk-timeline-sub" }, row.sub) : null,
        ),
        at
          ? h("time", { class: "desk-timeline-time", datetime: row.at }, at)
          : h("span", { class: "desk-timeline-time" }, row.at),
      );
    }),
  );
}
