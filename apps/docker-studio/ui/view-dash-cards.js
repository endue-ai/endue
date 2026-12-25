// The dashboard's cards under the charts: what needs attention (with a diagnosis by AI), the
// busiest containers, the Compose stacks, disk use with what is reclaimable, and the latest events.

import { meter, segments, sparkline } from "./chart.js";
import { button, dot, h, icon } from "./dom.js";
import { ago, bytes, memory, percent } from "./format.js";
import { problemOf, problemText, stateLabel } from "./model.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App */

/** A card with a heading, an optional link and its body. */
export function card(
  /** @type {string} */ title,
  /** @type {HTMLElement | HTMLElement[]} */ body,
  /** @type {{ cls?: string, action?: HTMLElement | null, sub?: string }} */ options = {},
) {
  return h(
    `article.card${options.cls ? `.${options.cls}` : ""}`,
    null,
    h(
      "header.card-head",
      null,
      h("h2", null, title),
      options.sub ? h("span.card-sub", null, options.sub) : null,
      options.action ?? null,
    ),
    body,
  );
}

const empty = (
  /** @type {string} */ text,
  /** @type {import("./dom.js").IconName} */ name = "check",
) => h("p.card-empty", null, icon(name), text);

/** @param {App} app @param {any} state */
export function attentionCard(app, state) {
  const troubled = state.containers
    .map((/** @type {any} */ c) => ({ c, problem: problemOf(c) }))
    .filter((/** @type {any} */ x) => x.problem)
    .slice(0, 5);
  const body = troubled.length
    ? h(
        "ul.rows",
        null,
        troubled.map(({ c, problem }) =>
          h(
            "li.row",
            null,
            dot(problem.level === "danger" ? "dead" : "restarting", problemText(problem)),
            h(
              "button.desk-btn.desk-btn-quiet.row-main",
              { type: "button", onClick: () => app.open({ kind: "container", id: c.id }) },
              h("b", null, c.name),
              h("small", null, problemText(problem)),
            ),
            button({
              label: t("common.logs"),
              icon: "logs",
              hideLabel: true,
              onClick: () => app.open({ kind: "container", id: c.id, tab: "logs" }),
            }),
            button({
              label: t("dash.diagnose"),
              icon: "sparkle",
              kind: "desk-btn-quiet ai",
              onClick: () => app.ai.diagnose(c.id),
            }),
          ),
        ),
      )
    : empty(t("dash.healthy"));
  return card(t("dash.needsAttention"), body, {
    cls: "attention",
    sub: troubled.length ? String(troubled.length) : "",
  });
}

/** @param {App} app @param {any} state */
export function consumersCard(app, state) {
  const cores = Math.max(1, state.engine.info?.cpus ?? 1);
  const limit = state.engine.info?.memory ?? 0;
  const rows = state.containers
    .filter((/** @type {any} */ c) => c.state === "running")
    .map((/** @type {any} */ c) => ({ c, s: app.live.history.get(c.id)?.latest }))
    .filter((/** @type {any} */ x) => x.s)
    .sort((/** @type {any} */ a, /** @type {any} */ b) => b.s.cpu - a.s.cpu)
    .slice(0, 5);
  const hist = (/** @type {string} */ id) => app.live.history.get(id);
  const body = rows.length
    ? [
        h(
          "div.consumer-head",
          { "aria-hidden": "true" },
          h("span", null, t("dash.container")),
          h("span", null, "CPU"),
          h("span", null, t("dash.memory")),
        ),
        h(
          "ul.rows",
          null,
          rows.map(({ c, s }) =>
            h(
              "li.row.consumer",
              null,
              h(
                "button.desk-btn.desk-btn-quiet.row-main",
                {
                  type: "button",
                  onClick: () => app.open({ kind: "container", id: c.id, tab: "stats" }),
                },
                h("b", null, c.name),
                h("small", null, c.image),
              ),
              h(
                "span.use",
                null,
                sparkline(hist(c.id)?.cpu.slice(-30) ?? [], {
                  width: 72,
                  height: 22,
                  color: "--desk-chart-1",
                }),
                meter(s.cpu / 100 / cores, t("dash.cpuOf", { name: c.name })),
                h("b", null, percent(s.cpu)),
              ),
              h(
                "span.use",
                null,
                sparkline(hist(c.id)?.mem.slice(-30) ?? [], {
                  width: 72,
                  height: 22,
                  color: "--desk-chart-2",
                }),
                meter(limit ? s.mem / limit : 0, t("dash.memoryOf", { name: c.name })),
                h("b", null, memory(s.mem)),
              ),
            ),
          ),
        ),
      ]
    : empty(state.engine.status === "up" ? t("dash.readingUse") : t("dash.noEngine"), "pulse");
  return card(t("dash.busiest"), body, { cls: "consumers" });
}

/** @param {App} app @param {any} state */
export function stacksCard(app, state) {
  /** @type {Map<string, any[]>} */
  const byProject = new Map();
  for (const c of state.containers) {
    if (!c.project) continue;
    const list = byProject.get(c.project) ?? [];
    list.push(c);
    byProject.set(c.project, list);
  }
  for (const p of state.projects) if (!byProject.has(p.name)) byProject.set(p.name, []);
  const names = [...byProject.keys()].sort();
  const body = names.length
    ? h(
        "ul.rows",
        null,
        names.map((name) => {
          const list = byProject.get(name) ?? [];
          const up = list.filter((c) => c.state === "running").length;
          return h(
            "li.row.stack-row",
            null,
            h(
              "button.desk-btn.desk-btn-quiet.row-main",
              { type: "button", onClick: () => app.open({ kind: "project", id: name }) },
              h("b", null, name),
              h(
                "span.service-dots",
                null,
                list.map((c) =>
                  dot(c.state, t("dash.dot", { name: c.service || c.name, state: stateLabel(c) })),
                ),
              ),
            ),
            h("small.stack-count", null, t("dash.stackRunning", { up, total: list.length })),
            up > 0
              ? button({
                  label: t("dash.stopStack", { name }),
                  icon: "stop",
                  hideLabel: true,
                  onClick: () => app.act.compose("stop", name),
                })
              : button({
                  label: t("dash.startStack", { name }),
                  icon: "play",
                  hideLabel: true,
                  onClick: () => app.act.compose("start", name),
                }),
          );
        }),
      )
    : empty(t("dash.noStacks"), "stack");
  return card(t("dash.stacks"), body, {
    cls: "stacks",
    action: button({
      label: t("common.all"),
      kind: "desk-btn-quiet link",
      onClick: () => app.go("compose"),
    }),
  });
}

/** @param {App} app @param {any} state */
export function diskCard(app, state) {
  const of = (/** @type {string} */ kind) =>
    state.disk.find((/** @type {any} */ d) => d.kind === kind);
  const parts = [
    { name: t("common.images"), kind: "images", color: "--desk-chart-1" },
    { name: t("common.containers"), kind: "containers", color: "--desk-chart-2" },
    { name: t("common.volumes"), kind: "volumes", color: "--desk-chart-3" },
    { name: t("dash.buildCache"), kind: "cache", color: "--desk-chart-4" },
  ].map((p) => {
    const row = of(p.kind);
    return {
      name: p.name,
      value: row?.size ?? 0,
      color: p.color,
      note: row?.reclaimable ? t("dash.reclaimable", { size: bytes(row.reclaimable) }) : "",
    };
  });
  const total = parts.reduce((s, p) => s + p.value, 0);
  const reclaim = state.disk.reduce(
    (/** @type {number} */ s, /** @type {any} */ d) => s + d.reclaimable,
    0,
  );
  const body = state.disk.length
    ? h(
        "div.disk",
        null,
        h(
          "p.disk-total",
          null,
          h("b", null, bytes(total)),
          h("span", null, ` ${t("dash.usedByDocker")}`),
        ),
        segments(parts, (v) => bytes(v), t("dash.diskUsed")),
        reclaim > 0
          ? button({
              label: t("dash.cleanUp", { size: bytes(reclaim) }),
              icon: "broom",
              kind: "desk-btn-primary",
              onClick: () => app.dialogs.cleanup(),
            })
          : null,
      )
    : empty(t("dash.readingDisk"), "disk");
  return card(t("dash.disk"), body, { cls: "disk-card" });
}

const VERBS = /** @type {Record<string, string>} */ ({
  create: "dash.verb.created",
  start: "dash.verb.started",
  stop: "dash.verb.stopped",
  die: "dash.verb.exited",
  kill: "dash.verb.killed",
  pause: "dash.verb.paused",
  unpause: "dash.verb.resumed",
  restart: "dash.verb.restarted",
  destroy: "dash.verb.removed",
  remove: "dash.verb.removed",
  oom: "dash.verb.oom",
  health_status: "dash.verb.health",
  rename: "dash.verb.renamed",
  pull: "dash.verb.pulled",
  push: "dash.verb.pushed",
  tag: "dash.verb.tagged",
  untag: "dash.verb.untagged",
  delete: "dash.verb.deleted",
  load: "dash.verb.loaded",
  import: "dash.verb.imported",
  save: "dash.verb.saved",
});

const ICON = /** @type {Record<string, import("./dom.js").IconName>} */ ({
  container: "container",
  image: "image",
  volume: "volume",
  network: "network",
});

/** What an event adds to its verb, in the desk's language. @param {{ action: string, detail: string }} a */
const detailOf = ({ action, detail }) =>
  action === "die"
    ? t("dash.exit", { code: detail })
    : ["healthy", "unhealthy", "starting"].includes(detail)
      ? t(`state.${detail}`)
      : detail;

/**
 * What went wrong by itself: out of memory, a check that fails, or an end nobody asked for. Docker
 * ends what it is told to stop with 143, or 137 where that takes too long; Ctrl+C ends with 130.
 * @param {{ action: string, detail: string }} a
 */
const failed = ({ action, detail }) =>
  action === "oom" ||
  detail === "unhealthy" ||
  (action === "die" && !["", "0", "130", "137", "143"].includes(String(detail)));

/** @param {App} _app @param {any} state */
export function activityCard(_app, state) {
  const now = Date.now();
  const list = state.activity.slice(0, 8);
  const body = list.length
    ? h(
        "ol.desk-timeline",
        null,
        list.map((/** @type {any} */ a) =>
          h(
            `li.desk-timeline-row${failed(a) ? ".is-failed" : ""}`,
            null,
            h(
              "span.desk-timeline-mark",
              null,
              icon(failed(a) ? "alert" : (ICON[a.kind] ?? "info")),
            ),
            h(
              "div.desk-timeline-text",
              null,
              h("b", null, a.name || a.id.slice(0, 12)),
              ` ${VERBS[a.action] ? t(VERBS[a.action]) : a.action}`,
              a.detail ? h("span.desk-timeline-sub", null, ` · ${detailOf(a)}`) : null,
            ),
            h(
              "time.desk-timeline-time",
              { datetime: new Date(a.time).toISOString() },
              ago(a.time, now),
            ),
          ),
        ),
      )
    : empty(t("dash.noEvents"), "clock");
  return card(t("dash.activity"), body, { cls: "activity-card", sub: t("dash.live") });
}
