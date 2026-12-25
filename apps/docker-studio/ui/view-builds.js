// The Builds section: the builds running now, each step as it goes (cached, done with its time,
// failed with its output, the one running with its last lines), the build cache and what clearing
// it frees, and the last twenty builds to open, run, build again or forget.

import { errorPanel } from "@endue-ai/ui";
import { button, h, icon, pill } from "./dom.js";
import { errorText } from "./errors.js";
import { ago, bytes, duration } from "./format.js";
import { language, t } from "./words.js";

const tenth = (/** @type {number} */ n) =>
  n.toLocaleString(language(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** @typedef {import("./studio.js").App} App @typedef {import("./actions-build.js").BuildRecord} BuildRecord */

const STEP_ICON = /** @type {Record<string, import("./dom.js").IconName>} */ ({
  cached: "layers",
  done: "check",
  error: "x",
});

/** One step's row; the running or failed one shows its last lines. */
function stepRow(
  /** @type {import("./build.js").Step | BuildRecord["steps"][number]} */ s,
  /** @type {boolean} */ open,
) {
  const output = "output" in s ? s.output : [];
  return h(
    `li.build-step.s-${s.status}`,
    null,
    h(
      "span.step-icon",
      null,
      s.status === "running" ? h("span.spinner") : icon(STEP_ICON[s.status] ?? "info", 13),
    ),
    s.stage ? h("span.step-stage.mono", null, s.stage) : h("span.step-stage"),
    h("span.step-name.mono", { title: s.name }, s.name),
    h(
      "span.step-time",
      null,
      s.status === "cached" ? t("builds.cached") : s.seconds ? `${tenth(s.seconds)} s` : "",
    ),
    open && output.length
      ? h("pre.desk-code.is-wrap.step-out", null, output.slice(-12).join("\n"))
      : null,
  );
}

/** @param {App} app */
export function createBuildsPage(app) {
  const live = h("section.builds-live");
  const cache = h("article.card.cache-card");
  const history = h("article.card");
  /** @type {Set<string>} */
  const opened = new Set();
  const element = h("div.page", null, live, h("div.builds-grid", null, history, cache));

  const drawLive = () => {
    const now = Date.now();
    live.replaceChildren(
      ...app.builds.active().map(({ record, model }) =>
        h(
          "article.card.build-live",
          null,
          h(
            "header.card-head",
            null,
            h("span.spinner"),
            h("h2", null, t("builds.building", { tag: record.tag })),
            h("span.card-sub.mono", null, record.context),
            h(
              "span.card-sub",
              null,
              t("builds.steps", {
                count: model.steps.length,
                time: duration(now - record.started),
              }),
            ),
            button({
              label: t("common.cancel"),
              icon: "x",
              kind: "desk-btn-quiet",
              onClick: () => app.builds.cancel(record.id),
            }),
          ),
          h(
            "ol.build-steps",
            null,
            model.steps.map((s) => stepRow(s, s.status === "running" || s.status === "error")),
          ),
        ),
      ),
    );
    live.hidden = app.builds.active().length === 0;
  };

  const drawCache = () => {
    const row = app.store.state.disk.find((d) => d.kind === "cache");
    cache.replaceChildren(
      h("header.card-head", null, h("h2", null, t("builds.cache"))),
      h(
        "div.cache-body",
        null,
        h(
          "p.disk-total",
          null,
          h("b", null, row ? bytes(row.size) : "–"),
          h("span", null, ` ${t("builds.keptFaster")}`),
        ),
        row ? h("p.muted", null, t("builds.reclaimable", { size: bytes(row.reclaimable) })) : null,
        button({
          label: t("builds.clearCache"),
          icon: "broom",
          onClick: () => void app.builds.pruneCache(),
        }),
      ),
    );
  };

  const drawHistory = () => {
    const list = app.builds.history();
    history.replaceChildren(
      h(
        "header.card-head",
        null,
        h("h2", null, t("builds.recent")),
        h("span.card-sub", null, String(list.length)),
      ),
      list.length
        ? h(
            "ul.rows.build-history",
            null,
            list.map((r) => {
              const open = opened.has(r.id);
              const model = app.builds.model(r.id);
              return h(
                "li.build-row",
                null,
                h(
                  "div.row",
                  null,
                  h(
                    `span.dot.st-${r.status === "ok" ? "running" : r.status === "failed" ? "failed" : "exited"}`,
                  ),
                  h(
                    "button.desk-btn.desk-btn-quiet.row-main",
                    {
                      type: "button",
                      "aria-expanded": open ? "true" : "false",
                      onClick: () => {
                        if (open) opened.delete(r.id);
                        else opened.add(r.id);
                        drawHistory();
                      },
                    },
                    h(
                      "b",
                      null,
                      r.tag,
                      " ",
                      r.status === "failed"
                        ? pill(t("builds.failed"), "bad")
                        : r.status === "cancelled"
                          ? pill(t("builds.cancelled"))
                          : pill(t("builds.built"), "ok"),
                    ),
                    h(
                      "small",
                      null,
                      `${r.summary} · ${duration(r.ended - r.started)} · ${ago(r.ended)}`,
                    ),
                  ),
                  r.status === "ok" && r.image
                    ? button({
                        label: t("builds.runImage", { image: r.image }),
                        icon: "play",
                        hideLabel: true,
                        onClick: () => app.dialogs.run(r.image),
                      })
                    : null,
                  button({
                    label: t("builds.again", { tag: r.tag }),
                    icon: "restart",
                    hideLabel: true,
                    onClick: () =>
                      void app.builds.start(r.form).catch((e) => app.toast(errorText(e), "danger")),
                  }),
                  button({
                    label: t("builds.forget"),
                    icon: "x",
                    hideLabel: true,
                    onClick: () => app.builds.forget(r.id),
                  }),
                ),
                open
                  ? h(
                      "div.build-detail",
                      null,
                      r.error
                        ? errorPanel(document, {
                            title: t("builds.notBuilt"),
                            cause: h("code", null, r.error),
                            actions: [
                              button({
                                label: t("builds.explain"),
                                icon: "sparkle",
                                onClick: () => app.ai.explainBuild(r, model),
                              }),
                            ],
                          })
                        : null,
                      h(
                        "ol.build-steps",
                        null,
                        (model?.steps ?? r.steps).map((s) => stepRow(s, s.status === "error")),
                      ),
                    )
                  : null,
              );
            }),
          )
        : h(
            "div.table-empty.desk-empty",
            null,
            icon("build", 28),
            h("b.desk-empty-title", null, t("builds.none")),
            button({
              label: t("builds.buildImage"),
              icon: "build",
              onClick: () => app.dialogs.build(),
            }),
          ),
    );
  };

  const off = app.builds.on(() => {
    drawLive();
    drawHistory();
  });
  const timer = setInterval(() => {
    if (document.visibilityState !== "hidden") drawLive();
  }, 1000);
  drawLive();
  drawHistory();
  drawCache();

  return {
    element,
    title: t("builds.title"),
    get subtitle() {
      const n = app.builds.active().length;
      return n ? t("builds.nowBuilding", { count: n }) : t("builds.subtitle");
    },
    tools: () => [
      button({
        label: t("builds.writeDockerfile"),
        icon: "wand",
        onClick: () => app.dialogs.scaffold(),
      }),
      button({
        label: t("builds.buildImage"),
        icon: "build",
        kind: "desk-btn-primary",
        onClick: () => app.dialogs.build(),
      }),
    ],
    /** @param {any} _s @param {Set<string>} changed */
    update(_s, changed) {
      if (changed.has("disk")) drawCache();
    },
    dispose() {
      off();
      clearInterval(timer);
    },
  };
}
