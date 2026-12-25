/**
 * The thread's rows (ADR 0411): the person's bubbles at the right, the agent's prose with its
 * time, the "New messages" line where the previous read falls, each turn's work as a box that
 * unfolds its tool groups, "Used in this turn", a line that sends the person to endue.ai for the
 * charts, cards and pictures a reply drew there (ADR 0753), and the run in flight with what it needs:
 * the card of its question, answered in the window (ADR 0729), or a line that sends them to endue.ai.
 */

import type { StudioMessage, StudioWork } from "@endue-ai/bridge";
import { prose } from "../../../eris/prose";
import { partFence } from "../../../eris-answer/said-parts";
import { failureLine, reported } from "../../../failure";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import { icon } from "../../../shell/icons";
import type { Press } from "../../../system/endue-open";
import type { EndueKey } from "../copy";
import { failed, text } from "../parts";
import { answerable, waiting } from "./ask";
import { type AskOptions, askAnswered, askCard } from "./ask-view";
import type { ThreadFailure } from "./controller";
import { newLineAt, type Run, type Thread, used, when, workLine } from "./model";

export interface RowsOptions {
  /** The work boxes unfolded, by message id ("run" for the one in flight). */
  open: Set<string>;
  toggle(id: string): void;
  retry(): void;
  openWeb?(press?: Press): void;
  /** What did not go through last, and the conversation read again when that was a read. */
  failure: ThreadFailure | undefined;
  reread(): void;
  /** Answer an agent's question in the window (ADR 0729); without it, a question sends to endue.ai. */
  ask?: AskOptions;
  /** Pin or unpin a message (ADR 0750); without it, messages have no pin. */
  pin?(m: StudioMessage): void;
  /** Rewind from a message (ADR 0751); absent while a reply runs. */
  rewind?(m: StudioMessage): void;
}

function workBox(
  ctx: ShellCtx,
  id: string,
  work: StudioWork,
  running: boolean,
  o: RowsOptions,
): HTMLElement {
  const lang = ctx.store.get().lang;
  const open = o.open.has(id);
  const groups = `thread-work-${id}`;
  return h(
    "div",
    { class: "thread-work", "data-work": running ? "running" : work.phase },
    h(
      "button",
      {
        class: "menu-item thread-work-head",
        type: "button",
        "aria-expanded": open ? "true" : "false",
        "aria-controls": groups,
        "data-key": `work-${id}`,
        title: text(ctx, "threadWorkDetails"),
        onClick: () => o.toggle(id),
      },
      running
        ? h("span", {
            class: "thread-star",
            role: "img",
            "aria-label": text(ctx, "threadWorking"),
            "data-working": "true",
          })
        : null,
      h("span", { class: "thread-work-line" }, workLine(lang, work, ctx.wall(), running)),
      work.failed
        ? h(
            "span",
            { class: "thread-work-failed" },
            text(ctx, "threadWorkFailed", { n: work.failed }),
          )
        : null,
      h("span", { class: "thread-chevron", "aria-hidden": "true" }, icon("chevron-down", 14)),
    ),
    h(
      "ul",
      { class: "thread-work-groups", id: groups, ...(open ? {} : { hidden: true }) },
      work.groups.map((g) =>
        h(
          "li",
          { class: "thread-work-group", "data-failed": g.failed ? "true" : "false" },
          h("span", { class: "thread-group-label" }, g.label),
          g.provider ? h("span", { class: "thread-group-provider" }, g.provider) : null,
          h("span", { class: "thread-group-calls" }, text(ctx, "threadGroupCalls", { n: g.calls })),
          g.failed
            ? h(
                "span",
                { class: "thread-work-failed" },
                text(ctx, "threadWorkFailed", { n: g.failed }),
              )
            : null,
        ),
      ),
    ),
  );
}

/** The tools whose result endue.ai draws in the conversation as a widget (ADR 0753). */
const WIDGET_TOOLS = new Set([
  "visualize",
  "render_connector_card",
  "generate_image",
  "show_visual",
]);

/** A reply that drew a chart, a card or a picture on endue.ai says so, with the way there. */
function widgetNote(ctx: ShellCtx, work: StudioWork | undefined, o: RowsOptions): Child {
  const drew = work?.groups.some((g) => WIDGET_TOOLS.has(g.label) && g.calls > g.failed);
  if (!drew || !o.openWeb) return null;
  return h(
    "div",
    { class: "thread-widgets", "data-widgets": "" },
    h("p", {}, text(ctx, "threadWidgets")),
    h(
      "button",
      { class: "btn btn-xs", type: "button", "data-action": "open-widgets", onClick: o.openWeb },
      text(ctx, "threadOpenWeb"),
    ),
  );
}

function usedRow(ctx: ShellCtx, work: StudioWork | undefined): Child {
  const { labels, more } = used(work);
  if (!labels.length) return null;
  return h(
    "div",
    { class: "thread-used" },
    h("span", { class: "thread-used-label" }, text(ctx, "threadUsed")),
    h(
      "ul",
      { class: "thread-chips" },
      labels.map((label) => h("li", { class: "tag" }, label)),
      more ? h("li", { class: "tag" }, text(ctx, "threadMore", { n: more })) : null,
    ),
  );
}

/** The question a message asked: its card while it waits, folded once answered (ADR 0729). */
function asked(ctx: ShellCtx, m: StudioMessage, o: RowsOptions, waits: boolean): Child {
  const q = m.question;
  if (!q) return null;
  if (q.answered) return askAnswered(ctx, q);
  if (waits && o.ask && answerable(q)) return askCard(ctx, q, o.ask, m.id);
  if (waits) return needsCallout(ctx, q.text, o);
  return h("p", { class: "ask-question thread-note" }, q.text);
}

function needsCallout(ctx: ShellCtx, message: string | undefined, o: RowsOptions): HTMLElement {
  return h(
    "div",
    { class: "thread-callout", "data-tone": "warning" },
    h(
      "div",
      { class: "thread-callout-body" },
      h("p", { class: "thread-callout-title" }, text(ctx, "threadNeedsYou")),
      h("p", {}, message ?? (o.openWeb ? text(ctx, "threadNeedsOpen") : "")),
    ),
    o.openWeb &&
      h(
        "button",
        {
          class: "btn btn-xs",
          type: "button",
          "data-action": "open-web",
          onClick: o.openWeb,
        },
        text(ctx, "threadOpenWeb"),
      ),
  );
}

/** A message's time, its pinned mark, its Pin or Unpin (ADR 0750) and its Rewind (ADR 0751). */
function meta(ctx: ShellCtx, m: StudioMessage, o: RowsOptions): HTMLElement {
  return h(
    "div",
    { class: "thread-meta" },
    m.pinnedAt
      ? h(
          "span",
          { class: "thread-pinned", "data-pinned": "" },
          icon("pin", 12),
          text(ctx, "pinMark"),
        )
      : null,
    h(
      "time",
      { class: "thread-time", datetime: m.createdAt },
      when(ctx.store.get().lang, m.createdAt, ctx.wall()),
    ),
    o.pin
      ? h(
          "button",
          {
            class: "icon-button thread-pin-toggle",
            type: "button",
            "aria-label": text(ctx, m.pinnedAt ? "pinUnpin" : "pinPin"),
            title: text(ctx, m.pinnedAt ? "pinUnpin" : "pinPin"),
            "aria-pressed": m.pinnedAt ? "true" : "false",
            "data-action": "pin-message",
            onClick: () => o.pin?.(m),
          },
          icon("pin", 12),
        )
      : null,
    o.rewind
      ? h(
          "button",
          {
            class: "icon-button thread-pin-toggle",
            type: "button",
            "aria-label": text(ctx, "rewindTitle"),
            title: text(ctx, "rewindTitle"),
            "data-action": "rewind-message",
            onClick: () => o.rewind?.(m),
          },
          icon("skip-back", 12),
        )
      : null,
  );
}

function message(ctx: ShellCtx, m: StudioMessage, o: RowsOptions, waits = false): HTMLElement {
  const time = meta(ctx, m, o);
  if (m.role === "user")
    return h(
      "li",
      { class: "thread-row is-mine", "data-message": m.id },
      m.text ? h("div", { class: "thread-bubble" }, m.text) : null,
      m.attachments
        ? h(
            "span",
            { class: "desk-chip thread-attached-count", "data-attachments": String(m.attachments) },
            icon("file", 12),
            text(ctx, "attachedCount", { n: m.attachments }),
          )
        : null,
      time,
    );
  return h(
    "li",
    { class: "thread-row is-agent", "data-message": m.id },
    m.work ? workBox(ctx, m.id, m.work, false, o) : null,
    m.text
      ? h(
          "div",
          { class: "thread-prose eris-prose" },
          prose(document, m.text, partFence(ctx.store.get().lang)),
        )
      : null,
    widgetNote(ctx, m.work, o),
    asked(ctx, m, o, waits),
    usedRow(ctx, m.work),
    time,
  );
}

/** Every message held, with the new-messages line where the previous read falls. */
export function messageRows(ctx: ShellCtx, t: Thread, o: RowsOptions): Child[] {
  if (t.reading && !t.messages.length)
    return [
      h(
        "li",
        { class: "thread-reading", "aria-label": text(ctx, "threadReading") },
        [0, 1, 2].map(() => h("span", { class: "thread-skeleton" })),
      ),
    ];
  const line = newLineAt(t.messages, t.previousReadAt);
  const waits = waiting(t)?.messageId;
  return t.messages.flatMap((m, i) => [
    i === line
      ? h(
          "li",
          { class: "thread-new", role: "separator", "aria-label": text(ctx, "threadNewMessages") },
          h("span", { class: "thread-new-label" }, text(ctx, "threadNewMessages")),
        )
      : null,
    message(ctx, m, o, m.id === waits),
  ]);
}

const FAILED = {
  read: "readFailed",
  send: "threadSendFailed",
  stop: "threadStopFailed",
} as const satisfies Record<ThreadFailure["of"], EndueKey>;

/** What did not go through last; a read has "Try again", a line is back in its field. */
function failureRow(ctx: ShellCtx, { failure, reread }: RowsOptions): Child {
  if (!failure) return null;
  return failed(ctx, FAILED[failure.of], failure.error, failure.of === "read" ? reread : undefined);
}

/** The run in flight, a stop, or what failed: below the messages. */
export function runRow(ctx: ShellCtx, t: Thread, o: RowsOptions): Child {
  const run: Run | undefined = t.run;
  if (!run) {
    if (o.failure) return failureRow(ctx, o);
    return t.stopped ? h("p", { class: "thread-note" }, text(ctx, "threadStopped")) : null;
  }
  const running = run.state !== "failed";
  return h(
    "div",
    { class: "thread-row is-agent is-running", "data-run": run.state, "aria-live": "polite" },
    run.work
      ? workBox(ctx, "run", run.work, running, o)
      : running
        ? h(
            "p",
            { class: "thread-working" },
            h("span", {
              class: "thread-star",
              role: "img",
              "aria-label": text(ctx, "threadWorking"),
              "data-working": "true",
            }),
            text(ctx, "threadWorking"),
          )
        : null,
    run.text
      ? h(
          "div",
          { class: "thread-prose eris-prose" },
          prose(document, run.text, partFence(ctx.store.get().lang)),
        )
      : null,
    run.state === "needs"
      ? run.question && o.ask && answerable(run.question)
        ? askCard(ctx, run.question, o.ask)
        : needsCallout(ctx, run.message ?? run.question?.text, o)
      : null,
    run.state === "failed"
      ? failureLine({
          ...(run.message
            ? reported(run.message, text(ctx, "threadFailed"))
            : { text: text(ctx, "threadFailed") }),
          ...(run.line && { retry: o.retry }),
        })
      : null,
    failureRow(ctx, o),
  );
}
