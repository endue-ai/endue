/**
 * The card of Eris's turn in flight (FT-06, ADR 0409), inside her card under her (`said.ts`): the
 * line she took in ("Heard" or "You wrote"), a row per component she goes to (`turn-model.ts`), her
 * answer filling as it comes, the work she handed to other agents as it stands now
 * (`turn-helpers.ts`), and while the turn runs a working line with the star and Stop (ER-01).
 * Once the turn ends the working line goes; the rows and the answer stay. A turn with no step shows
 * no card: her soul text or her card's text says it, as before. Changes are announced politely, once
 * per state change, and the end in words for screen readers only. How far along the turn is
 * (JV-25, ADR 0670) takes the working line's words when known, with a bar for its percentage;
 * what she checked before saying it is done (JV-26, ADR 0671) shows under her answer. A new turn
 * starts with an empty answer; her last answer, when it was on screen, stays apart at the top under
 * "Previous answer" (`turn-before.ts`), so the answer to come is never read as the old one.
 */
import type { Language } from "@endue-ai/bridge";
import type { BrainReply, BrainStep } from "../bridge/types";
import { attr, h } from "../shell/dom";
import { icon } from "../shell/icons";
import type { Part } from "./check";
import { erisText } from "./copy";
import type { Helper } from "./delegation";
import type { ProgressView } from "./progress-board";
import { prose } from "./prose";
import { mountTurnBefore } from "./turn-before";
import { mountTurnChecked } from "./turn-checked";
import { mountTurnHelpers } from "./turn-helpers";
import { type Component, type Hint, type Row, TurnModel } from "./turn-model";

type Lang = Language;
type Key = Parameters<typeof erisText>[1];

/** What the card's buttons do; the desk gives them their meaning. */
export interface TurnActions {
  stop(): void;
  /** A press on a row: its window forward, with its link; `e` holds the keys it held (ADR 0774). */
  press(row: Row, e?: MouseEvent): void;
  /** Bring the approval the row waits for forward. */
  review(row: Row): void;
  /** Stop a local agent's run. */
  stopRun(row: Row): void;
  /** Open an endue agent's conversation: in its window on the desk, with ⌘ on endue.ai. */
  conversation(row: Row, e?: MouseEvent): void;
  /** Open the conversation a delegated task went on in, as `conversation` does. */
  openConversation(url: string, e?: MouseEvent): void;
}

export interface TurnCard {
  readonly el: HTMLElement;
  /**
   * A new turn of `line`; `about` are the windows the line names, each a waiting row. `spoken`: she
   * heard the line, not read it.
   */
  begin(line: string, about?: Component[], spoken?: boolean): void;
  step(step: BrainStep, hint?: Hint): void;
  /** What a call of `command` names; `callId` is that call when the run knows it (ADR 0776). */
  hint(command: string, hint: Hint, callId?: string): void;
  /** The call of `command` the desk starts now: the newest one. */
  callOf(command: string): string | undefined;
  needs(approvalId: string, waiting: boolean): void;
  answer(soFar: string): void;
  /** The turn ended; true when the card stays: it has rows to show. */
  end(reply: Pick<BrainReply, "text" | "reason">): boolean;
  /** The tasks this turn handed to other agents, as they stand now; it goes on after the turn. */
  work(rows: readonly Helper[]): void;
  /** Whether the card is on screen now. */
  showing(): boolean;
  running(): boolean;
  /** The person closed it. */
  close(): void;
  /** Keep the working line's seconds current. */
  tick(): void;
  /** What the running turn is at now: the newest row at work, by name. */
  at(): string | undefined;
  /** How far along the turn is, in the working line; null puts back its own words. */
  progress(view: ProgressView | null): void;
  /** What she checked before saying the task is done (ADR 0671); it stays after the turn ends. */
  checked(parts: readonly Part[]): void;
}

const seconds = (ms: number) => Math.max(0, Math.round(ms / 1000));
/** How near its foot the body must be for what comes next to keep it at the foot. */
const STICK = 24;

/**
 * A turn with no step yet shows the card this long after it began: "Eris is thinking" with Stop,
 * so a slow answer can always be stopped (ER-05).
 */
export const THINKING_MS = 1500;

export function mountTurnCard(
  doc: Document,
  lang: () => Lang,
  now: () => number,
  act: TurnActions,
  /** Where a change is said politely; by default a live region of the card's own. */
  announce?: (text: string) => void,
  /** The face of the agent a delegated task went to (`turn-helpers.ts`). */
  face?: (row: Helper) => Node,
): TurnCard {
  const tr = (key: Key, vars?: Record<string, string | number>) => {
    let text = erisText(lang(), key);
    for (const [k, v] of Object.entries(vars ?? {})) text = text.replaceAll(`{${k}}`, String(v));
    return text;
  };
  const before = mountTurnBefore(doc, lang);
  const label = h("span", { class: "turn-line-label" });
  const words = h("span", { class: "turn-line-words" });
  const line = h("p", { class: "turn-line" }, label, " ", words);
  const rows = h("ul", { class: "turn-rows", hidden: true });
  const answer = h("div", { class: "turn-answer", hidden: true });
  const helpers = mountTurnHelpers(lang, (url, e) => act.openConversation(url, e), face);
  const checks = mountTurnChecked(lang);
  // The working line: the star (she is at work), how long, and Stop. It goes when the turn ends.
  const status = h("span", { class: "turn-working-text" });
  const stop = h("button", { class: "btn btn-outline turn-stop", type: "button" });
  const bar = h("progress", {
    class: "desk-progress turn-progress",
    max: "100",
    hidden: true,
  });
  const working = h(
    "div",
    { class: "turn-working", hidden: true },
    h("span", { class: "turn-mark", "aria-hidden": "true" }),
    status,
    stop,
    bar,
  );
  const told = announce ? null : h("p", { class: "sr-only", "aria-live": "polite" });
  const say =
    announce ??
    ((text: string) => {
      if (told) told.textContent = text;
    });
  // Everything that grows scrolls in one body, so the card keeps to the room her card has
  // (`said.ts`): the working line with Stop stays at the foot, however long the turn gets.
  const body = h(
    "div",
    { class: "turn-body" },
    before.el,
    line,
    rows,
    answer,
    checks.el,
    helpers.el,
  );
  const el = h("div", { class: "turn-card", role: "group", hidden: true }, body, working, told);
  /** Whether the body follows what comes last: until the person scrolls up from its foot. */
  let stuck = true;
  body.addEventListener("scroll", () => {
    stuck = body.scrollHeight - body.scrollTop - body.clientHeight < STICK;
  });
  /** While the turn runs, the newest part shows; once it ends, the top of her answer. */
  const follow = () => {
    if (!stuck || el.hidden) return;
    if (turn?.outcome && !answer.hidden) body.scrollTop = answer.offsetTop;
    else body.scrollTop = body.scrollHeight;
  };
  let turn: TurnModel | undefined;
  let closed = false;
  let announced = "";
  let shownAnswer = "";
  let shownStatus = "";
  let progress: ProgressView | null = null;

  /** A row's title, with how many times she called it when more than once (ER-01). */
  const titled = (row: Row): string => {
    const title = row.title ?? row.name;
    return row.calls > 1 ? `${title} · ${tr("turn.times", { n: row.calls })}` : title;
  };

  const sentence = (row: Row): string => {
    const title = row.title ?? row.name;
    switch (row.state) {
      case "waiting":
        return tr("turn.waiting");
      case "needs":
        return tr("turn.needs");
      case "failed":
        return row.message
          ? tr("turn.failed", { title, message: row.message })
          : tr("turn.failedPlain", { title });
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
    if (row.kind === "agent" && row.state === "working" && row.agent)
      return button(tr("turn.stopRun"), () => act.stopRun(row), "stop-run");
    if (row.kind === "endue" && row.agent)
      return button(tr("turn.conversation"), (e) => act.conversation(row, e), "conversation");
    return null;
  };
  const rowEl = (row: Row) => {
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
    const main = h(
      "button",
      {
        class: "menu-item turn-row-main",
        type: "button",
        "aria-label": `${row.name}: ${said}`,
        onClick: (e: MouseEvent) => act.press(row, e),
      },
      mark,
      name,
      h("span", { class: "turn-say" }, said),
    );
    return h(
      "li",
      { class: "turn-row", "data-state": row.state, "data-kind": row.kind, "data-row": row.key },
      main,
      extra(row),
    );
  };
  /** The working line's words while the turn runs, and how it ended, said once it does. */
  const statusText = (t: TurnModel) => {
    const c = t.counts();
    const s = seconds((t.ended ?? now()) - t.started);
    if (!t.outcome && progress) return `${progress.text} · ${tr("progress.seconds", { s })}`;
    if (!t.outcome && c.total === 0) return tr("turn.thinking", { s });
    if (!t.outcome) return tr("turn.working", { s });
    if (t.outcome === "stopped") return tr("turn.endedStopped", { steps: c.steps, s });
    if (t.outcome === "failed") return tr("turn.endedFailed", { steps: c.steps, s });
    return c.failed
      ? tr("turn.doneFailed", { steps: c.steps, failed: c.failed, s })
      : tr("turn.done", { steps: c.steps, s });
  };
  const visible = (t: TurnModel | undefined): t is TurnModel => {
    if (!t || closed) return false;
    // A turn with no step is her card's text and soul text, as before: the card is for the work,
    // and for a turn that runs long before its first step, so it can be stopped. Under her previous
    // answer it shows at once and keeps its own answer, so the new line and the new answer are seen
    // under the old one, not in its place.
    if (t.rows().length > 0) return true;
    if (before.showing()) return !t.outcome || t.answer.trim() !== "";
    return !t.outcome && now() - t.started >= THINKING_MS;
  };

  /** Draw what changed: rows on a state change, the answer as it fills, the working line's words. */
  const draw = (force = false) => {
    const t = turn;
    el.hidden = !visible(t);
    if (!t) return;
    // In the desk's language of this turn, not the one the card was made in (issue 1680).
    const stopWord = tr("turn.stop");
    if (stop.textContent !== stopWord) stop.textContent = stopWord;
    attr(el, "aria-label", tr("turn.label"));
    attr(rows, "aria-label", tr("turn.rows"));
    attr(bar, "aria-label", tr("progress.label"));
    const key = t.key();
    if (force || key !== announced) {
      const list = t.rows();
      rows.replaceChildren(...list.map(rowEl));
      rows.hidden = list.length === 0;
      if (key !== announced) {
        const ended = t.outcome ? statusText(t) : "";
        const changed = list.map((r) => `${r.name}: ${sentence(r)}`).join(". ");
        say([changed, ended].filter(Boolean).join(". "));
        announced = key;
      }
    }
    if (t.answer !== shownAnswer) {
      shownAnswer = t.answer;
      answer.replaceChildren(...prose(doc, t.answer));
      answer.hidden = !t.answer.trim();
    }
    const over = t.outcome !== undefined;
    working.hidden = over;
    const text = over ? "" : statusText(t);
    if (text !== shownStatus) {
      shownStatus = text;
      status.textContent = text;
    }
    const percent = over ? undefined : progress?.percent;
    bar.hidden = percent === undefined;
    if (percent !== undefined && bar.value !== percent) bar.value = percent;
    el.dataset.outcome = t.outcome ?? "running";
    follow();
  };

  stop.addEventListener("click", () => act.stop());

  return {
    el,
    begin(said, about, spoken = false) {
      // Her last answer stays apart only while it is on screen; the new turn's own starts empty.
      const last = turn;
      const onScreen = !el.hidden && last !== undefined && last.answer.trim() !== "";
      before.show(onScreen ? { line: last.line, answer: last.answer } : null);
      answer.replaceChildren();
      answer.hidden = true;
      turn = new TurnModel(said, now(), about);
      closed = false;
      progress = null;
      stuck = true;
      announced = "";
      shownAnswer = "";
      label.textContent = tr(spoken ? "turn.heard" : "turn.wrote");
      words.textContent = `“${said.trim()}”`;
      line.title = said;
      line.hidden = !said.trim();
      helpers.show([]);
      checks.show([]);
      draw(true);
    },
    step(step, hint) {
      turn?.step(step, now(), hint);
      draw();
    },
    callOf(command) {
      return turn?.newest(command);
    },
    hint(command, hint, callId) {
      turn?.hint(command, hint, callId);
      draw(true);
    },
    needs(approvalId, waiting) {
      turn?.needs(approvalId, waiting);
      draw();
    },
    answer(soFar) {
      turn?.delta(soFar);
      draw();
    },
    end(reply) {
      if (!turn) return false;
      turn.end(reply, now());
      draw(true);
      return visible(turn);
    },
    work(list) {
      const changed = helpers.show(list);
      if (changed && !el.hidden) say(changed);
      follow();
    },
    showing: () => !el.hidden,
    running: () => turn !== undefined && !turn.outcome,
    close() {
      closed = true;
      before.show(null);
      draw();
    },
    tick() {
      if (turn && !turn.outcome) draw();
    },
    at: () =>
      turn && !turn.outcome ? turn.rows().findLast((r) => r.state === "working")?.name : undefined,
    progress(view) {
      progress = view;
      if (turn && !turn.outcome) draw();
    },
    checked(parts) {
      const changed = checks.show(parts);
      if (changed && !el.hidden) say(changed);
      follow();
    },
  };
}
