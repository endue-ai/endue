import type { StudioProjectTicket as Ticket } from "@endue-ai/bridge";
import { h } from "../../shell/dom";
import { button, status, type Words } from "./controls";

export function ticketView(
  t: Words,
  row: Ticket,
  on: {
    open: (key: string) => void;
    assign: () => void;
    start: () => void;
    close: () => void;
    activity: () => void;
    plan: () => void;
    dispute: (id: string) => void;
  },
) {
  const { summary: s, content: c } = row;
  if (!c) return [h("h2", {}, s.key), h("p", {}, t("restricted")), h("p", {}, status(t, s.column))];
  const rights = c.viewer,
    revision = c.revision !== undefined;
  return [
    h("small", { class: "endue-line-meta" }, s.key),
    h("h2", {}, c.title),
    h("p", {}, status(t, s.column)),
    c.description && h("p", { class: "document-body" }, c.description),
    c.room && h("p", {}, t("room"), " · ", c.room.name),
    c.assignee && h("p", {}, t("assignee"), " · ", t(c.assignee.kind), " · ", c.assignee.id),
    c.now?.text && h("p", {}, c.now.text),
    c.now?.waiting_question && h("p", {}, c.now.waiting_question),
    h(
      "div",
      { class: "endue-actions" },
      rights?.can_start && revision && button(t("startTicket"), "start-ticket", on.start),
      rights?.can_assign && revision && button(t("assign"), "assign", on.assign),
      rights?.can_close && revision && button(t("closeTicket"), "close-ticket", on.close),
      button(t("activity"), "activity", on.activity),
      c.plan && button(t("plan"), "plan", on.plan),
    ),
    c.acceptance &&
      c.acceptance.length > 0 &&
      h(
        "section",
        {},
        h("h3", {}, t("criteria")),
        h(
          "ul",
          {},
          c.acceptance.map((a) => h("li", {}, a)),
        ),
      ),
    c.stages &&
      c.stages.length > 0 &&
      h(
        "section",
        {},
        h("h3", {}, t("stages")),
        h(
          "ol",
          {},
          c.stages.map((s) => h("li", {}, s.title, " · ", s.state)),
        ),
      ),
    c.children &&
      c.children.length > 0 &&
      h(
        "section",
        {},
        h("h3", {}, t("children")),
        c.children.map((k) =>
          button(k.title ? k.key + " · " + k.title : k.key, "child-" + k.id, () => on.open(k.key)),
        ),
      ),
    c.assumptions &&
      c.assumptions.length > 0 &&
      h(
        "section",
        {},
        h("h3", {}, t("assumptions")),
        c.assumptions.map((a) =>
          h(
            "p",
            {},
            a.text,
            " ",
            a.disputed_at
              ? t("disputed")
              : rights?.can_amend &&
                  button(t("dispute"), "dispute-" + a.id, () => on.dispute(a.id)),
          ),
        ),
      ),
    c.hands &&
      c.hands.length > 0 &&
      h(
        "section",
        {},
        h("h3", {}, t("hand")),
        c.hands.map((x) => h("p", {}, x.summary)),
      ),
    c.releases &&
      c.releases.length > 0 &&
      h(
        "section",
        {},
        h("h3", {}, t("releases")),
        c.releases.map((x) => h("p", {}, x.deployment.name, " · ", x.status, " · ", x.commit_sha)),
      ),
  ];
}
