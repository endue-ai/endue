/**
 * One of her tasks in the task panel (ADR 0758, ADR 0769), drawn from `task-detail.ts`: a head on the
 * panel's time line that unfolds it (when it began, its state's mark, its request with the icons of
 * where it went, its number and the one line of what it does now or waits for, and on the right how
 * long with a word: waiting, working, since handed, took), and under it how far along it is, a row
 * per place it went (a press brings it forward, as on her card), the work it handed to other agents
 * (`task-handed.ts`), what she checked and her answer, with Stop and Answer. The star marks only what
 * is at work; a step that needs the person has a warning dot after its words, one that failed its
 * words in danger text.
 */
import type { Language } from "@endue-ai/bridge";
import { calledPart } from "../calls/record";
import { ASK_NOW } from "../eris/ask-mount";
import { erisText } from "../eris/copy";
import type { Helper } from "../eris/delegation";
import { pressRow } from "../eris/row-press";
import { stopTask } from "../eris/task-control";
import { type ErisTask, isOpen } from "../eris/tasks";
import type { Row } from "../eris/turn-model";
import { passedPart } from "../friends/passed";
import type { ShellCtx } from "./context";
import { type Child, h } from "./dom";
import {
  clockOf,
  type Group,
  handedOf,
  metaOf,
  type Summary,
  standingOf,
  stepSentence,
  summaryOf,
  type Tr,
  timeOf,
} from "./task-detail";
import { button, handedRow, mark } from "./task-handed";
import { placeIcons, statusMark } from "./task-marks";
import { installReplay, openReplay, replayable, replayControl } from "./task-replay";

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
  /** The wall clock, for when a continued session was last active. */
  wall: number;
  /** Whether handed task `id` is unfolded, and what folds or unfolds it (ADR 0763). */
  handedOpen(id: string): boolean;
  flipHanded(id: string): void;
}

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
        onClick: (e: MouseEvent) => pressRow(p.ctx, row, url, e),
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
    t.passed ? passedPart(p.lang, t.passed) : null,
    t.called ? calledPart(p.lang, t.called) : null,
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

/**
 * A task after the first in its line (ADR 0779), and whether it still waits its turn: one that
 * follows, a part of a split request named by `part` ("2-1"), or the sum of the parts (ADR 0781).
 */
export interface Next {
  queued: boolean;
  part?: string;
  sums?: boolean;
}

/** The first task of a request she split (ADR 0781): into how many parts, how many ended. */
export interface Split {
  count: number;
  ended: number;
}

/** The one line under its request: a task that waits its turn says what it waits for. */
function sayOf(
  p: RowParts,
  t: ErisTask,
  queued: boolean,
  handed: Helper[],
  split?: Split,
): Summary {
  if (queued) return { text: p.tr(t.sums ? "taskSumQueuedText" : "taskQueuedText") };
  if (split && t.state !== "waiting" && t.state !== "failed")
    return { text: p.tr("taskSplitText", { ...split }), working: isOpen(t) };
  return summaryOf(p.lang, p.tr, t, handed, p.now);
}

export function taskRow(p: RowParts, t: ErisTask, group: Group, next?: Next, split?: Split): Child {
  const open = isOpen(t);
  const handed = handedOf(t, p.helpers);
  const queued = open && next?.queued === true;
  const said = sayOf(p, t, queued, handed, split);
  const unfolded = p.unfolded(t);
  const took = timeOf(t, group, p.now);
  const time = elapsed(took.ms);
  const word = p.tr(queued ? "taskQueuedFor" : took.word);
  const began = clockOf(p.lang, p.wall - (p.now - t.startedAt));
  // A part's chip names it with its line's number: "2-1".
  const n = open && t.n > 0 && !next?.part ? p.tr("taskNumber", { n: t.n }) : "";
  const head = h(
    "button",
    {
      class: "menu-item task-head",
      type: "button",
      "data-key": `task-toggle-${t.key}`,
      "aria-expanded": String(unfolded),
      "aria-controls": `task-detail-${t.key}`,
      "aria-label": `${n || next?.part ? `${n || next?.part} ` : ""}${t.line}: ${said.text}, ${time} ${word}`,
      title: p.tr("taskDetails", { line: t.line }),
      onClick: () => p.fold(t.key),
    },
    h("span", { class: "task-at", title: p.tr("taskStartedAt", { time: began }) }, began),
    statusMark(t, group, queued),
    h(
      "span",
      { class: "task-main" },
      h(
        "span",
        { class: "task-top" },
        next?.part
          ? h("span", { class: "task-part-chip" }, next.part)
          : next
            ? h("span", { class: "task-next-chip" }, p.tr("taskFollows"))
            : null,
        h("span", { class: "task-line" }, t.line),
        placeIcons(t, handed),
      ),
      h(
        "span",
        { class: "task-now", "data-tone": said.tone ?? null },
        n ? h("span", { class: "task-num" }, `${n} · `) : null,
        h("span", { class: "task-now-text" }, said.text),
      ),
    ),
    h(
      "span",
      { class: "task-time" },
      h("span", { class: "task-took" }, time),
      h("span", { class: "task-time-word" }, word),
    ),
  );
  // Stop and Answer show with how it goes, Replay once it went to another app's window (ADR 0831):
  // folded, a task is one line of the time line.
  // The replays' app installed, or offered by name while it is missing and official (ADR 0911).
  const replay = replayable(t)
    ? replayControl(p.ctx.runtime.apps?.listed?.() ?? [], p.lang)
    : undefined;
  const acts =
    unfolded && (open || replay)
      ? h(
          "div",
          { class: "task-acts" },
          open && t.state === "waiting"
            ? button(`task-answer-${t.key}`, p.tr("taskAnswer"), p.answer)
            : null,
          open && t.turnId
            ? button(`task-stop-${t.key}`, p.tr("taskStop"), () => void stopTask(p.ctx, t.key))
            : null,
          replay?.kind === "open"
            ? button(`task-replay-${t.key}`, p.tr("taskReplay"), () => {
                void openReplay(p.ctx.runtime, t);
              })
            : replay?.kind === "install"
              ? button(
                  `task-replay-install-${t.key}`,
                  p.tr("taskReplayInstall", { app: replay.name }),
                  () => void installReplay(p.ctx.runtime),
                )
              : null,
        )
      : null;
  return h(
    "article",
    {
      class: "task-row",
      "data-state": t.state,
      "data-listed": group,
      "data-task": String(t.key),
      "data-open": String(unfolded),
      "data-next": next ? (queued ? "queued" : next.part ? "part" : "on") : null,
    },
    head,
    unfolded ? detail(p, t, handed) : null,
    acts,
  );
}
