import type {
  StudioWorkAccess,
  StudioWorkCommandKind,
  StudioWorkItemDetail,
  StudioWorkNewRunReason,
  StudioWorkResultDetail,
} from "@endue-ai/bridge";
import { failureLine } from "../../failure";
import { type Child, h } from "../../shell/dom";
import { leads, timeline } from "../../shell/timeline";
import { action, field, label, select } from "./controls";
import { lines } from "./lists";
import type { Controls } from "./panel";
import type { Data, Route } from "./state";

/** How a run went, for its mark in the history; one that was stopped or waits says neither. */
function went(status: string) {
  if (status === "done") return "done";
  if (["failed", "partial_failed"].includes(status)) return "failed";
  return ["queued", "planning", "running"].includes(status) ? "working" : undefined;
}

function itemControls(c: Controls, d: StudioWorkItemDetail, rights: StudioWorkAccess): Child[] {
  const { w, space, api, draft } = c;
  const i = d.item,
    run = i.latest_run;
  const live =
    run &&
    ["queued", "planning", "running", "waiting", "paused"].includes(run.status) &&
    !run.cancel_requested;
  const canPauseOrResume =
    live && rights.run && run.pattern !== "coordinate" && run.pattern !== "admin";
  const team = run?.pattern === "analyze_write_review";
  const end = ["failed", "partly_done", "stopped"].includes(i.display_status);
  const command = (kind: StudioWorkCommandKind) =>
    action(
      w(kind),
      kind,
      () => {
        if (run)
          c.write(async () => {
            await api.command(space, { runId: run.id, revision: run.revision, command: kind });
          });
      },
      false,
      kind === "cancel",
    );
  const text = (name: "instruction" | "criteria" | "deliverables") =>
    field(w(name), name, draft[name] ?? "", true, 2000, (v) => {
      draft[name] = v;
    });
  const start = (reason: StudioWorkNewRunReason) => {
    const instruction = draft.instruction?.trim(),
      excludedCriteria = lines(draft.criteria),
      excludedDeliverables = lines(draft.deliverables);
    if (
      ((reason === "revise" || reason === "amend") && !instruction) ||
      (reason === "narrow_scope" && !excludedCriteria.length && !excludedDeliverables.length)
    )
      return;
    const fields = {
      itemId: i.id,
      reason,
      ...((reason === "revise" || reason === "amend") && { instruction }),
      ...(reason === "narrow_scope" && { excludedCriteria, excludedDeliverables }),
    };
    const requestId = c.key([space, fields]);
    c.write(async () => {
      await api.start(space, { ...fields, requestId });
    });
  };
  const change =
    rights.update &&
    rights.run &&
    !d.pending_change &&
    !["pausing", "stopping"].includes(i.display_status) &&
    (live ||
      i.display_status === "done" ||
      i.display_status === "partly_done" ||
      run?.status_reason === "review_exhausted");
  const reason = draft.reason === "narrow_scope" ? "narrow_scope" : live ? "amend" : "revise";
  return [
    h("h3", {}, i.title),
    h("p", {}, d.request.goal),
    h("p", {}, label(w, i.display_status)),
    i.room_id &&
      h(
        "p",
        {},
        `${w("rooms")} · ${c.rooms().find((room) => room.id === i.room_id)?.name ?? i.room_id}`,
      ),
    d.request.deliverables.map((v) => h("p", {}, `${v.key} · ${label(w, v.kind)}`)),
    d.request.acceptance_criteria.map((value) => h("p", {}, value)),
    run && action(w("run"), "run", () => c.go({ view: "run", id: run.id })),
    action(w("history"), "history", () => c.go({ view: "history", id: i.id })),
    canPauseOrResume &&
      !run.pause_requested &&
      ["queued", "preparing", "in_progress", "needs_you"].includes(i.display_status) &&
      command("pause"),
    canPauseOrResume && i.display_status === "paused" && command("resume"),
    live && rights.cancel && i.display_status !== "stopping" && command("cancel"),
    live &&
      rights.run &&
      i.room_id &&
      run.pattern === "discussion" &&
      i.display_status === "in_progress" &&
      command("conclude"),
    rights.run &&
      end &&
      !d.pending_change &&
      !d.attention_items.some((a) => a.kind === "review_exhausted" && a.state === "open") &&
      run?.status_reason !== "review_exhausted" &&
      action(w("retry"), "retry", () => start("retry")),
    change &&
      h(
        "details",
        { open: !!draft.reason },
        h("summary", {}, w("runUpdate")),
        select(
          w("runUpdate"),
          "reason",
          reason,
          [
            [live ? "amend" : "revise", w(live ? "amend" : "revise")],
            ...(team ? [["narrow_scope", w("narrowScope")] as [string, string]] : []),
          ],
          (v) => {
            draft.reason = v;
            c.draw();
          },
        ),
        reason === "narrow_scope" ? [text("criteria"), text("deliverables")] : text("instruction"),
        action(label(w, reason), "start", () => start(reason)),
      ),
    d.results.map((r) => action(r.title, "result", () => c.go({ view: "result", id: r.id }))),
  ];
}
function resultControls(c: Controls, d: StudioWorkResultDetail, rights: StudioWorkAccess): Child[] {
  const { api, space, w, draft } = c;
  const r = d.result;
  const versions = [...d.versions].sort((a, b) => a.version_no - b.version_no);
  const options: [string, string][] = versions.map((v) => [
    v.id,
    w("versionLabel", { n: v.version_no }),
  ]);
  const accepted = versions.find((v) => v.id === r.accepted_version_id);
  const selected = draft.version ?? r.accepted_version_id ?? r.latest_version?.id;
  const base = draft.base ?? r.latest_version?.id;
  return [
    h("h3", {}, r.title),
    h(
      "p",
      { "data-latest": "" },
      `${w("latest")} · ${r.latest_version ? w("versionLabel", { n: r.latest_version.version_no }) : w("unavailable")}`,
    ),
    h(
      "p",
      { "data-accepted": "" },
      `${w("accepted")} · ${accepted ? w("versionLabel", { n: accepted.version_no }) : (r.accepted_version_id ?? w("unselected"))}`,
    ),
    versions.map((v) =>
      h("p", {}, `${w("versionLabel", { n: v.version_no })} · ${v.created_at} · ${v.artifact_id}`),
    ),
    rights.submit &&
      base && [
        select(w("selectBase"), "base", base, options, (v) => {
          draft.base = v;
          c.draw();
        }),
        field(w("artifact"), "artifact", draft.artifact ?? "", false, 128, (v) => {
          draft.artifact = v;
        }),
        action(w("version"), "version", () => {
          const artifactId = draft.artifact?.trim();
          if (!artifactId) return;
          draft.base = base;
          const fields = { resultId: r.id, baseVersionId: base, artifactId };
          const requestId = c.key([space, fields]);
          c.write(async () => {
            await api.version(space, { ...fields, requestId });
          });
        }),
      ],
    rights.accept &&
      selected && [
        select(w("pick"), "version", selected, options, (v) => {
          draft.version = v;
          c.draw();
        }),
        action(
          w("accept"),
          "accept",
          () =>
            c.write(async () => {
              await api.accept(space, {
                resultId: r.id,
                revision: r.revision,
                versionId: selected,
              });
            }),
          selected === r.accepted_version_id,
        ),
      ],
    rights.accept &&
      r.accepted_version_id &&
      action(w("clear"), "clear", () =>
        c.write(async () => {
          await api.clear(space, { resultId: r.id, revision: r.revision });
        }),
      ),
  ];
}
export function details(c: Controls, r: Route, d: Data): Child[] {
  const { w, go } = c;
  if (d.item) return itemControls(c, d.item, d.access);
  if (d.result) return resultControls(c, d.result, d.access);
  const cost = (v: { state: string; settled_credits?: number }) =>
    v.state === "available" && v.settled_credits !== undefined
      ? w("credits", { n: v.settled_credits })
      : w("unavailable");
  if (d.run) {
    const run = d.run;
    return [
      h("h3", {}, w("run")),
      h("p", {}, label(w, run.status)),
      run.tasks.map((t) => h("p", {}, `${t.title} · ${label(w, t.status)}`)),
      d.costFailure !== undefined &&
        failureLine({
          title: `${w("cost")} · ${w("unavailable")}`,
          error: d.costFailure,
          retry: () => c.reload(),
        }),
      d.cost && h("p", {}, `${w("cost")} · ${cost(d.cost)}`),
      action(w("back"), "back", () => go({ view: "item", id: run.work_item_id })),
    ];
  }
  if (d.history) {
    const hist = d.history;
    return [
      h("h3", {}, w("history")),
      hist.summary &&
        h(
          "p",
          {},
          `${w("runs")} ${hist.summary.run_count} · ${w("tokens")} ${hist.summary.tokens.total} · ${w("duration")} ${Math.round(hist.summary.active_ms / 1000)}`,
        ),
      !hist.runs.length && h("p", {}, w("emptyHistory")),
      timeline(
        hist.runs.map((run) => ({
          text: [
            leads(w("runLabel", { n: run.sequence }), { "data-work": "run" }, () =>
              go({ view: "run", id: run.id }),
            ),
            ` ${label(w, run.status)}`,
          ],
          sub: [
            run.tokens && `${w("tokens")} ${run.tokens.total}`,
            run.active_ms !== undefined && `${w("duration")} ${Math.round(run.active_ms / 1000)}`,
            run.models?.join(", "),
            run.reason && label(w, run.reason),
            hist.cost_visible && d.access.cost && cost(run.cost),
          ]
            .filter(Boolean)
            .join(" · "),
          at: run.created_at,
          went: went(run.status),
        })),
        c.lang(),
      ),
      hist.truncated && h("p", {}, w("truncated")),
      action(w("back"), "back", () => go({ view: "item", id: r.id })),
    ];
  }
  return [];
}
