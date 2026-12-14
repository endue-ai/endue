/**
 * One of her tasks in the task panel (ADR 0757), drawn from `task-detail.ts`: a head that unfolds it
 * (its number, its request, the one line of what it does now with the star while she is at it, how
 * long), and under it, along a thread line, how far along it is, a row per place it went (a press
 * brings it forward, as on her card), the work it handed to other agents, what she checked and her
 * answer. Stop and Answer stay under the head. The star marks only what is at work; a step that
 * needs the person has a warning dot after its words, one that failed its words in danger text.
 */
import type { Language } from "@endue-ai/bridge";
import { ASK_NOW } from "../eris/ask-mount";
import { erisText } from "../eris/copy";
import { type Helper, helperStateLabel, STOP_TASK } from "../eris/delegation";
import { pressRow } from "../eris/row-press";
import { stopTask } from "../eris/task-control";
import { type ErisTask, isOpen } from "../eris/tasks";
import type { Row } from "../eris/turn-model";
import { runGesture } from "../gesture";
import type { ShellCtx } from "./context";
import { type Child, h } from "./dom";
import { icon } from "./icons";
import {
  busy,
  handedOf,
  metaOf,
  standingOf,
  stepSentence,
  summaryOf,
  type Tr,
} from "./task-detail";

/** m:ss of `ms`. */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export interface RowParts {
  ctx: ShellCtx;
  lang: Language;
  tr: Tr;
  now: number;
  helpers: readonly Helper[];
  /** Whether task `key` is unfolded, and what folds or unfolds it. */
  unfolded(t: ErisTask): boolean;
  fold(key: number): void;
  /** Put the caret in the talk line: a question is answered in words (ADR 0725). */
  answer(): void;
}

const mark = (state: string) =>
  state === "done"
    ? icon("check", 14)
    : h("span", { class: "task-mark", "data-state": state, "aria-hidden": "true" });

const button = (key: string, words: string, press: () => void) =>
  h(
    "button",
    { class: "btn btn-outline btn-xs", type: "button", "data-key": key, onClick: press },
    words,
  );

/** A place it went: a press brings it forward; one that waits has her ask it again. */
function stepRow(p: RowParts, t: ErisTask, row: Row): Child {
  const said = stepSentence(p.lang, row);
  const url = t.urls?.[row.key];
  return h(
    "li",
    { class: "task-step", "data-state": row.state, "data-row": row.key },
    h(
      "button",
      {
        class: "menu-item task-step-main",
        type: "button",
        "data-key": `task-step-${t.key}-${row.key}`,
        "aria-label": `${row.name}: ${said}`,
        onClick: () => pressRow(p.ctx, row, url),
      },
      mark(row.state),
      h("span", { class: "task-step-name" }, row.name),
      h("span", { class: "task-step-say" }, said),
    ),
    row.state === "needs"
      ? button(`task-review-${t.key}`, erisText(p.lang, "turn.review"), () => {
          void p.ctx.runtime.commands.run(ASK_NOW).catch(() => undefined);
        })
      : null,
  );
}

/** A task it handed to another agent: who, how it stands, what it asked; its conversation, Stop. */
export function handedRow(p: RowParts, r: Helper): Child {
  const state = erisText(p.lang, helperStateLabel(r.state));
  const url = r.conversationUrl;
  const words = r.text.trim() || r.task;
  return h(
    "li",
    { class: "task-step task-handed", "data-state": r.state, "data-handed": r.id },
    h("span", { class: "task-step-plain" }, mark(busy(r) ? "working" : r.state)),
    h(
      "span",
      { class: "task-step-text" },
      h("span", { class: "task-step-name" }, r.name),
      h("span", { class: "task-step-say" }, `${state} · ${words}`),
    ),
    url
      ? button(`handed-open-${r.id}`, erisText(p.lang, "turn.conversation"), () => {
          void p.ctx.bridge.studio?.open(url);
        })
      : null,
    busy(r)
      ? button(`helper-stop-${r.id}`, p.tr("taskStop"), () => {
          void runGesture(p.ctx.runtime, STOP_TASK, { id: r.id });
        })
      : null,
  );
}

/** What it went through, along its thread line. */
function detail(p: RowParts, t: ErisTask, handed: readonly Helper[]): Child {
  const s = standingOf(t, handed);
  const steps = t.steps ?? [];
  const parts = t.checked ?? [];
  const met = parts.filter((x) => x.state !== "missing").length;
  return h(
    "div",
    { class: "task-detail", id: `task-detail-${t.key}` },
    isOpen(t) && s.percent !== undefined
      ? h("progress", {
          class: "desk-progress task-progress",
          max: "100",
          value: String(s.percent),
          "aria-label": erisText(p.lang, "progress.label"),
        })
      : null,
    steps.length
      ? h(
          "ul",
          { class: "task-steps", "aria-label": p.tr("taskSteps") },
          ...steps.map((r) => stepRow(p, t, r)),
        )
      : null,
    handed.length
      ? h(
          "div",
          { class: "task-part" },
          h("p", { class: "task-part-title" }, erisText(p.lang, "turn.helpers")),
          h("ul", { class: "task-steps" }, ...handed.map((r) => handedRow(p, r))),
        )
      : null,
    parts.length
      ? h(
          "div",
          { class: "task-part" },
          h(
            "p",
            { class: "task-part-title" },
            `${erisText(p.lang, "check.title")} · ${met}/${parts.length}`,
          ),
          h(
            "ul",
            { class: "task-steps" },
            ...parts.map((x) =>
              h(
                "li",
                { class: "task-step task-check", "data-state": x.state },
                h(
                  "span",
                  { class: "task-step-plain" },
                  mark(x.state === "missing" ? "needs" : "done"),
                ),
                h(
                  "span",
                  { class: "task-step-text" },
                  h("span", { class: "task-step-say" }, x.part),
                  h("span", { class: "task-check-state" }, erisText(p.lang, `check.${x.state}`)),
                ),
              ),
            ),
          ),
        )
      : null,
    !isOpen(t) && t.reply ? h("p", { class: "task-reply" }, t.reply) : null,
    h("p", { class: "task-meta" }, metaOf(p.tr, t)),
  );
}

export function taskRow(p: RowParts, t: ErisTask): Child {
  const open = isOpen(t);
  const handed = handedOf(t, p.helpers);
  const said = summaryOf(p.lang, p.tr, t, handed, p.now);
  const unfolded = p.unfolded(t);
  const lead = open
    ? h("span", { class: "task-n", "aria-hidden": "true" }, String(t.n))
    : h(
        "span",
        { class: "task-n task-end", "aria-hidden": "true" },
        icon(t.state === "done" ? "check" : t.state === "failed" ? "close" : "minus", 14),
      );
  const time = elapsed((t.endedAt ?? p.now) - t.startedAt);
  const head = h(
    "button",
    {
      class: "menu-item task-head",
      type: "button",
      "data-key": `task-toggle-${t.key}`,
      "aria-expanded": String(unfolded),
      "aria-controls": `task-detail-${t.key}`,
      "aria-label": `${open ? `${t.n}. ` : ""}${t.line}: ${said.text}, ${time}`,
      title: p.tr("taskDetails", { line: t.line }),
      onClick: () => p.fold(t.key),
    },
    lead,
    h(
      "span",
      { class: "task-main" },
      h("span", { class: "task-line" }, t.line),
      h(
        "span",
        { class: "task-now", "data-tone": said.tone ?? null },
        said.working ? mark("working") : null,
        h("span", { class: "task-now-text" }, said.text),
        said.tone === "warning" ? mark("needs") : null,
      ),
    ),
    h("span", { class: "task-time" }, time),
    h(
      "span",
      { class: "task-fold", "aria-hidden": "true" },
      icon(unfolded ? "chevron-up" : "chevron-down", 14),
    ),
  );
  const acts = open
    ? h(
        "div",
        { class: "task-acts" },
        t.state === "waiting" ? button(`task-answer-${t.key}`, p.tr("taskAnswer"), p.answer) : null,
        t.turnId
          ? button(`task-stop-${t.key}`, p.tr("taskStop"), () => void stopTask(p.ctx, t.key))
          : null,
      )
    : null;
  return h(
    "article",
    {
      class: "task-row",
      "data-state": t.state,
      "data-task": String(t.key),
      "data-open": String(unfolded),
    },
    head,
    unfolded ? detail(p, t, handed) : null,
    acts,
  );
}
