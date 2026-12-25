// The downloads under Discover: each with its progress, speed and time left, paused, resumed,
// cancelled or cleared; a finished file loads from here.
import { errorPanel } from "@endue-ai/ui";
import { fill, h, icon, iconButton } from "./dom.js";
import { formatBytes } from "./models.js";
import { failed, t, thrown } from "./say.js";

/** @typedef {import("./app.js").App} App */

/** "3 min left". @param {number} seconds */
export function timeLeft(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  if (seconds < 60) return t("downloads.left.seconds", { value: Math.ceil(seconds) });
  if (seconds < 3600) return t("downloads.left.minutes", { value: Math.ceil(seconds / 60) });
  return t("downloads.left.hours", { value: (seconds / 3600).toFixed(1) });
}

/** Why a download stopped; Resume, beside it, goes on. @param {import("./downloads.js").Download} d */
const why = (d) =>
  errorPanel(document, { ...failed(t("downloads.failed"), thrown(d)), look: "compact" });

/** @param {App} app */
export function downloadsView(app) {
  const { S } = app;
  const el = h("section.lm-downloads", { "aria-label": t("downloads.title") });

  function draw() {
    const list = S.get().downloads;
    el.hidden = !list.length;
    if (!list.length) return;
    const running = list.filter((d) => d.state === "running").length;
    fill(
      el,
      h(
        "header.lm-downloads-head",
        null,
        icon("download"),
        h("strong", null, t("downloads.title")),
        running ? h("span.lm-muted", null, t("downloads.running", { count: running })) : null,
      ),
      h(
        "div.lm-downloads-list",
        null,
        list.map((d) => {
          const share = d.total ? Math.min(1, d.received / d.total) : 0;
          const left = d.speed && d.total ? timeLeft((d.total - d.received) / d.speed) : "";
          const words =
            d.state === "done"
              ? t("downloads.done")
              : d.state === "paused"
                ? t("downloads.paused")
                : d.state === "queued"
                  ? t("downloads.waiting")
                  : [
                      d.status,
                      t("downloads.of", {
                        received: formatBytes(d.received),
                        total: formatBytes(d.total),
                      }),
                      d.speed ? `${formatBytes(d.speed)}/s` : "",
                      left,
                    ]
                      .filter(Boolean)
                      .join(" · ");
          const local =
            d.kind === "file" && d.state === "done"
              ? S.get().local.find((m) => m.path === d.path)
              : undefined;
          return h(
            "div.lm-download",
            { dataset: { state: d.state } },
            h("div.lm-download-icon", null, icon(d.kind === "ollama" ? "server" : "cube")),
            h(
              "div.lm-download-main",
              null,
              h(
                "div.lm-download-name",
                null,
                h("strong", null, d.repo ? d.repo.split("/")[1] : d.name),
                d.repo
                  ? h("span.desk-badge", null, d.quant ?? d.name)
                  : h("span.lm-muted", null, t("downloads.intoOllama")),
              ),
              h(
                "div.desk-progress.lm-download-bar",
                null,
                h("span", { style: { width: `${Math.round(share * 100)}%` } }),
              ),
              d.state === "failed" ? why(d) : h("div.lm-download-words", null, words),
            ),
            h(
              "div.lm-download-actions",
              null,
              local
                ? h(
                    "button.desk-btn",
                    { type: "button", onClick: () => void app.local.load(local) },
                    icon("play"),
                    t("action.load"),
                  )
                : null,
              d.state === "running"
                ? iconButton("stop", t("downloads.pause"), () => app.local.downloads.pause(d.id))
                : null,
              d.state === "paused" || d.state === "failed"
                ? iconButton("play", t("downloads.resume"), () => app.local.downloads.resume(d.id))
                : null,
              d.state === "done"
                ? iconButton("x", t("downloads.clear"), () => app.local.downloads.clear(d.id))
                : iconButton(
                    "trash",
                    t("downloads.cancel"),
                    () => void app.local.downloads.cancel(d.id),
                  ),
            ),
          );
        }),
      ),
    );
  }

  S.on(["downloads", "local"], draw);
  draw();
  return { el };
}
