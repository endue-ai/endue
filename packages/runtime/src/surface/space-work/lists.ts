import type { StudioWorkAttentionRow, StudioWorkPage } from "@endue-ai/bridge";
import { type Child, h } from "../../shell/dom";
import { action, field, label, select, type Word } from "./controls";
import { metrics } from "./metrics";
import type { Controls } from "./panel";
import type { Data, Route } from "./state";

function pager(c: Controls, p: StudioWorkPage) {
  const move = (page: number) => {
    c.f.page = page;
    c.reload();
  };
  return h(
    "div",
    { class: "endue-actions" },
    action(c.w("previous"), "previous", () => move(p.page - 1), p.page <= 1),
    h("span", {}, c.w("page", { page: p.page, total: p.total })),
    action(c.w("next"), "next", () => move(p.page + 1), !p.has_next_page),
  );
}
export const lines = (v?: string) =>
  v
    ?.split("\n")
    .map((x) => x.trim())
    .filter(Boolean) ?? [];
function attention(c: Controls, a: StudioWorkAttentionRow) {
  const { w, api, space, draft } = c;
  const prefix = `${a.id}/`;
  const input = (name: string, caption: Word, multi = false) =>
    field(w(caption), name, draft[prefix + name] ?? "", multi, 4000, (v) => {
      draft[prefix + name] = v;
    });
  const option = a.options.find((o) => o.key === draft[`${prefix}option`]) ?? a.options[0];
  const narrow = option?.key === "finish_narrowed";
  return h(
    "article",
    { class: "endue-question" },
    h("h3", {}, a.detail.question ?? label(w, a.reason)),
    h("span", {}, label(w, a.state)),
    a.work_item_id && action(w("work"), "item", () => c.go({ view: "item", id: a.work_item_id })),
    a.state === "open" &&
      option && [
        select(
          w("options"),
          "option",
          option.key,
          a.options.map((o) => [o.key, label(w, o.key)]),
          (v) => {
            draft[`${prefix}option`] = v;
            c.draw();
          },
        ),
        option.requires_input && input("answer", "answer"),
        narrow && [
          input("criteria", "criteria", true),
          input("deliverables", "deliverables", true),
        ],
        action(w("resolve"), "resolve", () => {
          const answer = draft[`${prefix}answer`]?.trim();
          if (option.requires_input && !answer) return;
          c.write(async () => {
            await api.resolve(space, {
              attentionId: a.id,
              revision: a.revision,
              optionKey: option.key,
              ...(answer && option.requires_input && { input: answer }),
              ...(narrow && {
                excludedCriteria: lines(draft[`${prefix}criteria`]),
                excludedDeliverables: lines(draft[`${prefix}deliverables`]),
              }),
            });
          });
        }),
      ],
  );
}
export function lists(c: Controls, route: Route, d: Data): Child[] {
  const { w, f, go, api, space, draft } = c;
  const reset = () => {
    f.page = 1;
    c.reload();
  };
  if (route.view === "new" && d.access.create) {
    const kinds = ["document", "report", "findings", "ticket_draft", "dataset"] as const;
    const kind = kinds.find((k) => k === draft.kind) ?? "document";
    return [
      h("h3", {}, w("new")),
      d.list?.items.map((i) => action(i.title, "item", () => go({ view: "item", id: i.id }))),
      field(w("goal"), "goal", draft.goal ?? "", true, 2000, (v) => {
        draft.goal = v;
      }),
      select(
        w("kind"),
        "kind",
        kind,
        kinds.map((k) => [k, label(w, k)]),
        (v) => {
          draft.kind = v;
          c.draw();
        },
      ),
      action(w("create"), "create", () => {
        const goal = draft.goal?.trim();
        if (!goal) return;
        const requestId = c.key([space, "create", goal, kind]);
        c.write(async () => {
          const r = await api.create(space, { goal, kind, requestId });
          return { view: "item", id: r.item.id };
        });
      }),
    ];
  }
  if (d.list) {
    return [
      h("h3", {}, w("work")),
      d.access.create && action(w("new"), "new", () => go({ view: "new" })),
      select(
        w("status"),
        "status",
        f.status,
        [
          ["all", w("all")],
          ["active", w("active")],
        ],
        (v) => {
          f.status = v;
          reset();
        },
      ),
      select(
        w("rooms"),
        "rooms",
        f.rooms,
        [
          ["all", w("all")],
          ["active", w("roomActive")],
          ["none", w("none")],
        ],
        (v) => {
          f.rooms = v;
          reset();
        },
      ),
      !d.list.items.length && h("p", {}, w("emptyWork")),
      d.list.items.map((i) =>
        h(
          "div",
          { class: "desk-row" },
          action(i.title, "item", () => go({ view: "item", id: i.id })),
          label(w, i.display_status),
          i.room_id && (c.rooms().find((room) => room.id === i.room_id)?.name ?? i.room_id),
        ),
      ),
      pager(c, d.list.pagination),
    ];
  }
  if (d.results) {
    const choices = c.rooms();
    return [
      h("h3", {}, w("results")),
      choices.length
        ? select(
            w("rooms"),
            "room",
            f.roomId,
            [["", w("all")], ...choices.map((room) => [room.id, room.name] as [string, string])],
            (v) => {
              f.roomId = v;
              reset();
            },
          )
        : [
            field(w("room"), "room", draft.room ?? f.roomId, false, 128, (v) => {
              draft.room = v;
            }),
            action(w("filter"), "filter", () => {
              f.roomId = (draft.room ?? f.roomId).trim();
              reset();
            }),
          ],
      !d.results.items.length && h("p", {}, w("emptyResults")),
      d.results.items.map((r) => action(r.title, "result", () => go({ view: "result", id: r.id }))),
      pager(c, d.results.pagination),
    ];
  }
  if (d.attention) {
    const blocked = route.view === "blocked";
    const rows = blocked ? d.attention.items.filter((a) => a.work_item_id) : d.attention.items;
    return [
      h("h3", {}, w(blocked ? "blocked" : "attention")),
      !blocked &&
        select(
          w("status"),
          "attentionState",
          f.attention,
          (["open", "resolved", "dismissed", "expired"] as const).map((k) => [k, w(k)]),
          (v) => {
            f.attention = v;
            c.reload();
          },
        ),
      !rows.length && h("p", {}, w(blocked ? "emptyBlocked" : "emptyAttention")),
      rows.map((a) => attention(c, a)),
    ];
  }
  if (d.analytics) {
    const a = d.analytics;
    return [
      h("h3", {}, w("insights")),
      select(
        w("days"),
        "days",
        String(f.days),
        ["7", "30", "90"].map((k) => [k, k]),
        (v) => {
          f.days = Number(v);
          c.reload();
        },
      ),
      h("p", {}, `${a.range.from} – ${a.range.to}`),
      ...(["runs", "runs_succeeded", "runs_failed", "messages"] as const).map((k) =>
        h(
          "p",
          {},
          `${w(k === "runs_succeeded" ? "succeeded" : k === "runs_failed" ? "failed" : k)} ${a.totals[k]} · ${w("lastPeriod")} ${a.previous[k]}`,
        ),
      ),
      ...metrics(w, a, d.access.cost),
      action(w("blocked"), "blocked", () => go({ view: "blocked" })),
      action(w("audit"), "audit", () => go({ view: "audit" })),
    ];
  }
  if (d.audit) {
    return [
      h("h3", {}, w("audit")),
      !d.audit.entries.length && h("p", {}, w("emptyAudit")),
      d.audit.entries.map((e) =>
        h("p", {}, `${e.at} · ${e.actor.name ?? e.actor.kind} · ${e.action}`),
      ),
      f.cursor &&
        action(w("previous"), "previous", () => {
          const cursors = (draft.cursors ?? "").split("\n");
          const prev = cursors.pop();
          if (prev) f.cursor = prev;
          else delete f.cursor;
          draft.cursors = cursors.join("\n");
          c.reload();
        }),
      d.audit.next_cursor &&
        action(w("next"), "next", () => {
          draft.cursors = [
            ...(draft.cursors ? draft.cursors.split("\n") : []),
            f.cursor ?? "",
          ].join("\n");
          f.cursor = d.audit?.next_cursor;
          c.reload();
        }),
    ];
  }
  return [];
}
