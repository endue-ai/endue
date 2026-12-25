import type { StudioLobbyMessage, StudioWallNote } from "@endue-ai/bridge";
import { failureLine, reported } from "../../failure";
import { camelKey } from "../../i18n/messages";
import { h } from "../../shell/dom";
import { button } from "../space-documents/controls";
import type { Words } from "./words";

export function lobbyArticle(m: StudioLobbyMessage, messages: StudioLobbyMessage[], t: Words) {
  const author = (row: StudioLobbyMessage) =>
    row.author.is_self ? t("you") : row.author.kind === "agent" ? t("agent") : t("member");
  const parent = m.reply_to && messages.find((x) => x.id === m.reply_to);
  const flow = m.kickoff,
    news = m.news;
  const status =
    flow &&
    (["running", "awaitingApproval", "done", "failed", "denied"] as const).find(
      (x) => x === camelKey(flow.status),
    );
  const kind =
    news && (["received", "hand", "released", "closed"] as const).find((x) => x === news.kind);
  const pending = m.reply_state === "pending";
  return h(
    "article",
    { class: "space-entry", "data-message": m.id },
    h("strong", {}, author(m)),
    h("time", { class: "endue-line-meta", datetime: m.created_at }, m.created_at),
    parent && h("p", { class: "endue-line-meta" }, t("replyTo", { who: author(parent) })),
    h("p", { class: "endue-kind" }, m.body),
    pending &&
      h("small", {}, t(Date.now() - Date.parse(m.created_at) > 300_000 ? "noReply" : "waiting")),
    m.reply_state === "failed" &&
      failureLine(
        m.reply_error ? reported(m.reply_error, t("failedReply")) : { text: t("failedReply") },
      ),
    news && h("p", {}, kind ? t(kind) : news.kind, " · ", news.ticket_key),
    flow &&
      h(
        "section",
        {},
        h("strong", {}, status ? t(status) : flow.status),
        flow.project && h("p", {}, flow.project.name, " · ", flow.project.code),
        flow.ticket && h("p", {}, flow.ticket.key),
        flow.pending && h("p", {}, flow.pending.permission),
        flow.assumptions.map((x) => h("p", {}, x)),
        flow.failure &&
          failureLine({ error: { code: flow.failure.code, message: flow.failure.step } }),
        flow.note && h("p", {}, flow.note),
      ),
  );
}

export function wallArticle(
  note: StudioWallNote,
  moderate: boolean,
  t: Words,
  onModerate: (visible: boolean) => void,
  onRemove: () => void,
) {
  return h(
    "article",
    { class: "space-entry", "data-note": note.number },
    h("strong", {}, note.author.name || t("member")),
    note.author.did_host && h("span", { class: "endue-line-meta" }, note.author.did_host),
    h("time", { class: "endue-line-meta", datetime: note.created_at }, note.created_at),
    h("p", {}, note.body),
    note.status === "hidden" && h("small", {}, t("hidden")),
    note.status === "held" &&
      h("small", {}, t("held"), note.held_reason && " · " + note.held_reason),
    h(
      "div",
      { class: "endue-actions" },
      moderate &&
        note.status !== "visible" &&
        button(t("show"), "show-" + note.number, () => onModerate(true)),
      moderate &&
        note.status !== "hidden" &&
        button(t("hide"), "hide-" + note.number, () => onModerate(false)),
      note.can_delete && button(t("remove"), "remove-" + note.number, onRemove),
    ),
  );
}
