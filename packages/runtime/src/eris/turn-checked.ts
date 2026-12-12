/**
 * What Eris checked before she said a task was done (JV-26, ADR 0671), in her turn's card: each
 * part of the request with its state, met, fixed or missing, the missing ones first in words. It
 * follows her checks as they come; a later check of a part replaces the earlier one (`turn.ts`).
 */
import type { Language } from "@endue-ai/bridge";
import { h, render } from "../shell/dom";
import { icon } from "../shell/icons";
import type { Part, PartState } from "./check";
import { erisText } from "./copy";

type Key = Parameters<typeof erisText>[1];

const STATE_KEYS: Record<PartState, Key> = {
  met: "check.met",
  fixed: "check.fixed",
  missing: "check.missing",
};

export interface TurnChecked {
  readonly el: HTMLElement;
  /** Show these parts; none hides the list. Returns what changed, to be said, or "". */
  show(parts: readonly Part[]): string;
}

export function mountTurnChecked(lang: () => Language): TurnChecked {
  const tr = (key: Key, vars: Record<string, string | number> = {}) => {
    let text = erisText(lang(), key);
    for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
    return text;
  };
  const title = h("p", { class: "turn-checked-title" });
  const list = h("ul", { class: "turn-checked-parts" });
  const el = h("div", { class: "turn-checked", hidden: true }, title, list);
  let said = "";
  return {
    el,
    show(parts) {
      title.textContent = tr("check.title");
      list.setAttribute("aria-label", tr("check.title"));
      el.hidden = parts.length === 0;
      render(list, () =>
        parts.map((p) =>
          h(
            "li",
            { class: "turn-checked-part", "data-state": p.state, title: p.evidence ?? "" },
            p.state === "missing"
              ? h("span", { class: "turn-mark", "aria-hidden": "true" })
              : icon("check", 14),
            h("span", { class: "turn-checked-words" }, p.part),
            h("span", { class: "turn-checked-state" }, tr(STATE_KEYS[p.state])),
          ),
        ),
      );
      const missing = parts.filter((p) => p.state === "missing").length;
      const now = parts.length
        ? tr(missing ? "check.saidMissing" : "check.said", { n: parts.length, missing })
        : "";
      if (now === said) return "";
      said = now;
      return now;
    },
  };
}
