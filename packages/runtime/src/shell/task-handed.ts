/**
 * A task she handed to another agent, in the task panel (ADR 0758, ADR 0763): the program's mark,
 * its name, how it stands and what it asked, and the session it continues ("continues yesterday
 * 22:40's session", its title on hover). It unfolds to why she chose that agent, the session's
 * title, the baton it received (ADR 0762) and Open session, the agent's screen on that session.
 * A follow-up or work handed over from another task sits under that task and says so (ADR 0764).
 * One that has not started says what it waits for: its turn, or the person's yes on its baton or
 * to change files, with the warning dot (JN-04); one at work says what its agent does now, from its
 * run's last step (JN-02). Its conversation and Stop stay beside it.
 */
import { rowGist } from "../eris/agent-steps";
import { erisText } from "../eris/copy";
import { type Helper, helperLabel, STOP_TASK } from "../eris/delegation";
import { runGesture } from "../gesture";
import { openTalk } from "../system/endue-open";
import { isLocalAgent } from "../system/local-ids";
import { type Child, h } from "./dom";
import { icon } from "./icons";
import { localMark } from "./marks";
import { busy, sessionLine } from "./task-detail";
import type { RowParts } from "./task-row";

export const mark = (state: string) =>
  state === "done"
    ? icon("check", 14)
    : h("span", { class: "task-mark", "data-state": state, "aria-hidden": "true" });

export const button = (key: string, words: string, press: (e: MouseEvent) => void) =>
  h(
    "button",
    { class: "btn btn-outline btn-xs", type: "button", "data-key": key, onClick: press },
    words,
  );

/** The session a press opens: the one its run works in, else the one it was given. */
const sessionOf = (r: Helper) =>
  r.source === "local" && isLocalAgent(r.agent) ? (r.sessionId ?? r.session) : undefined;

/** Its mark: the warning dot while it waits for the person, none while it waits its turn. */
const markOf = (r: Helper) =>
  r.state === "queued" && r.waiting
    ? r.waiting === "turn"
      ? "queued"
      : "needs"
    : busy(r)
      ? "working"
      : r.state;

/** What it unfolds to: why, the session's title, the baton, Open session. */
function more(p: RowParts, r: Helper): Child {
  const session = sessionOf(r);
  return h(
    "div",
    { class: "task-handed-more", id: `handed-more-${r.id}` },
    r.why
      ? h(
          "p",
          { class: "task-handed-why" },
          h("span", { class: "task-part-title" }, p.tr("taskWhy")),
          h("span", {}, r.why),
        )
      : null,
    r.sessionTitle
      ? h("p", { class: "task-handed-why" }, p.tr("taskSessionNamed", { title: r.sessionTitle }))
      : null,
    r.baton
      ? h(
          "div",
          { class: "task-part" },
          h("p", { class: "task-part-title" }, p.tr("taskBaton")),
          h("p", { class: "task-baton" }, r.baton),
        )
      : null,
    session && isLocalAgent(r.agent)
      ? h(
          "div",
          { class: "task-handed-acts" },
          button(`handed-session-${r.id}`, p.tr("taskOpenSession"), () => {
            void p.ctx.runtime.commands
              .run("desk.agents.open", { agent: r.agent, session })
              .catch(() => undefined);
          }),
        )
      : null,
  );
}

/** A task it handed to another agent: who, how it stands, what it asked; its conversation, Stop. */
export function handedRow(p: RowParts, r: Helper): Child {
  const state = erisText(p.lang, helperLabel(r));
  const url = r.conversationUrl;
  const words = r.text.trim() || r.task;
  const line = sessionLine(p.lang, p.tr, r, p.wall);
  const doing = r.state === "running" ? rowGist(p.ctx.store.get(), r) : undefined;
  const unfolds = Boolean(r.why || r.baton || r.sessionTitle || sessionOf(r));
  // What it follows (ADR 0764): one more piece for the same agent, or work handed over to it.
  const before = r.follows && p.helpers.find((h) => h.id === r.follows?.task);
  const link = r.follows
    ? r.follows.how === "add"
      ? p.tr("taskFollowUp")
      : p.tr("taskHandedFrom", { name: before?.name ?? r.follows.task })
    : undefined;
  const unfolded = unfolds && p.handedOpen(r.id);
  const text = [
    // A long name ends in an ellipsis and reads whole on hover.
    h(
      "span",
      { class: "task-step-name", title: r.name },
      r.source === "local" && isLocalAgent(r.agent) ? localMark(r.agent, 12) : null,
      h("span", { class: "task-step-label" }, r.name),
    ),
    link ? h("span", { class: "task-handed-link" }, link) : null,
    h("span", { class: "task-step-say" }, `${state} · ${words}`),
    doing ? h("span", { class: "task-handed-now" }, doing) : null,
    line
      ? h(
          "span",
          { class: "task-handed-session", ...(line.title ? { title: line.title } : {}) },
          line.text,
        )
      : null,
  ];
  return h(
    "li",
    {
      class: "task-step task-handed",
      "data-state": r.state,
      "data-handed": r.id,
      // The light threads find a handed task's row by it (W-07).
      "data-helper": r.id,
      "data-open": unfolds ? String(unfolded) : null,
      "data-follows": r.follows?.how ?? null,
      "data-waiting": r.state === "queued" ? (r.waiting ?? null) : null,
    },
    h("span", { class: "task-step-plain" }, mark(markOf(r))),
    unfolds
      ? h(
          "button",
          {
            class: "menu-item task-handed-head",
            type: "button",
            "data-key": `handed-more-${r.id}`,
            "aria-expanded": String(unfolded),
            "aria-controls": `handed-more-${r.id}`,
            onClick: () => p.flipHanded(r.id),
          },
          ...text,
          h(
            "span",
            { class: "task-fold", "aria-hidden": "true" },
            icon(unfolded ? "chevron-up" : "chevron-down", 14),
          ),
        )
      : h("span", { class: "task-step-text" }, ...text),
    url
      ? button(`handed-open-${r.id}`, erisText(p.lang, "turn.conversation"), (e) =>
          openTalk(p.ctx, { url, ...(r.agent ? { agent: r.agent } : {}) }, e),
        )
      : null,
    busy(r)
      ? button(`helper-stop-${r.id}`, p.tr("taskStop"), () => {
          void runGesture(p.ctx.runtime, STOP_TASK, { id: r.id });
        })
      : null,
    unfolded ? more(p, r) : null,
  );
}
