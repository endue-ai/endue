/**
 * One row of the card of Eris's turn (`turn-card.ts`): the component she went to, with a mark for
 * how it stands, what she does there in a sentence, one line of what it found or why it failed, and
 * the one action it offers: review, reload, stop its run, or its conversation.
 */
import type { Language } from "@endue-ai/bridge";
import { h } from "../shell/dom";
import { icon } from "../shell/icons";
import { erisText } from "./copy";
import { failedSentence, failureOf, failureWords, rowTitle } from "./row-words";
import type { TurnActions } from "./turn-card";
import type { Row } from "./turn-model";

type Key = Parameters<typeof erisText>[1];

export interface TurnRows {
  /** How the row stands, in words. */
  sentence(row: Row): string;
  el(row: Row): HTMLLIElement;
}

/** `calls` says how much she did in a row that a log of its own follows; null for any other row. */
export function turnRows(
  lang: () => Language,
  act: TurnActions,
  calls: (row: Row) => string | null = () => null,
): TurnRows {
  const tr = (key: Key, vars?: Record<string, string | number>) => erisText(lang(), key, vars);

  /** A row's title, with how many times she called it when more than once (ER-01). */
  const titled = (row: Row): string => {
    const title = calls(row) ?? rowTitle(row);
    const many = row.calls > 1 && calls(row) === null;
    return many ? `${title} · ${tr("turn.times", { n: row.calls })}` : title;
  };
  const sentence = (row: Row): string => {
    switch (row.state) {
      case "waiting":
        return tr("turn.waiting");
      case "needs":
        return tr("turn.needs");
      case "failed":
        return failedSentence(lang(), row);
      case "stopped":
        return tr("turn.stopped");
      case "sent":
        return tr("turn.sent");
      case "done":
        return row.took === undefined || row.took < 100
          ? titled(row)
          : `${titled(row)} · ${tr("turn.took", { s: (row.took / 1000).toFixed(1) })}`;
      default:
        return titled(row);
    }
  };
  const extra = (row: Row): HTMLElement | null => {
    const button = (label: string, run: (e: MouseEvent) => void, kind: string) =>
      h(
        "button",
        { class: "btn btn-xs turn-row-act", type: "button", "data-act": kind, onClick: run },
        label,
      );
    if (row.state === "needs") return button(tr("turn.review"), () => act.review(row), "review");
    // An app that stopped answers nothing until it loads again: the row offers that.
    const failure = row.state === "failed" ? failureOf(row.message) : undefined;
    const reload = act.reload;
    if (failure?.kind === "stopped" && failure.app && reload) {
      const app = failure.app;
      return button(tr("turn.reload"), () => reload(app), "reload");
    }
    if (row.kind === "agent" && row.state === "working" && row.agent)
      return button(tr("turn.stopRun"), () => act.stopRun(row), "stop-run");
    if (row.kind === "endue" && row.agent)
      return button(tr("turn.conversation"), (e) => act.conversation(row, e), "conversation");
    return null;
  };
  const el = (row: Row) => {
    const mark =
      row.state === "done"
        ? icon("check", 14)
        : h("span", { class: "turn-mark", "aria-hidden": "true" });
    const name = h(
      "span",
      { class: "turn-name" },
      row.name,
      row.place ? h("small", {}, row.place) : null,
    );
    const said = sentence(row);
    // What a call that answered found, in one line (ADR 0760): an agent's reply, a list's count.
    const gist = row.state === "done" && calls(row) === null ? row.gist?.trim() : undefined;
    // Why one failed goes under what failed; its own words stay for whoever looks closer.
    const why = row.state === "failed" ? failureWords(lang(), row.message) : undefined;
    const main = h(
      "button",
      {
        class: "menu-item turn-row-main",
        type: "button",
        "aria-label": [`${row.name}: ${said}`, gist].filter(Boolean).join(". "),
        onClick: (e: MouseEvent) => act.press(row, e),
      },
      mark,
      name,
      h(
        "span",
        { class: "turn-say" },
        why ? tr("turn.failedPlain", { title: rowTitle(row) }) : said,
      ),
      gist ? h("span", { class: "turn-gist" }, gist) : null,
      why ? h("span", { class: "turn-why", title: row.message }, why) : null,
    );
    return h(
      "li",
      { class: "turn-row", "data-state": row.state, "data-kind": row.kind, "data-row": row.key },
      main,
      extra(row),
    );
  };
  return { sentence, el };
}
