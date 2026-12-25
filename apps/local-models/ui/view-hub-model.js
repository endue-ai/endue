// One Hugging Face repository in Discover: what it is (parameters, architecture, context, license,
// downloads), each quantization's files with their size and whether they fit, the one suggested,
// Download (for the built-in engine) or Pull (into Ollama), and the model card.
import { errorPanel, initials } from "@endue-ai/ui";
import { fill, h, icon, iconButton } from "./dom.js";
import { targetOf } from "./downloads.js";
import { bestQuant, pageOf, repoCaps } from "./hub.js";
import { renderMarkdown } from "./markdown.js";
import { FIT_WORDS, fitOf, kvBytes } from "./memory.js";
import { formatBytes, formatContext } from "./models.js";
import { number, t } from "./say.js";
import { CAPS } from "./view-picker.js";

/**
 * @typedef {import("./app.js").App} App
 * @typedef {import("./hub.js").HubDetails} HubDetails
 */

/** 1_234_567 → "1.2M". @param {number} n */
export const count = (n) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : number(n);

/** "4.0B parameters". @param {number | undefined} n */
const paramWords = (n) =>
  !n ? undefined : n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : `${Math.round(n / 1e6)}M`;

/** @param {App} app @param {HubDetails} d @param {string} card */
export function hubModelView(app, d, card) {
  const { S } = app;
  const mem = S.get().memory;
  // The cache for an 8K context, about: a tenth of the weights for most models of this size. What was
  // measured on this computer corrects it.
  const correction = app.measure?.correction() ?? { factor: 1, count: 0 };
  const fitting = (/** @type {number} */ size) =>
    fitOf((size + Math.max(size * 0.08, kvBytes({}, 8192)) + 600_000_000) * correction.factor, mem);
  const best = bestQuant(d.quants, fitting);
  const ollama = S.get().servers.find((s) => s.kind === "ollama" && s.status === "online");
  const onDisk = new Set(S.get().local.map((m) => m.path));
  const caps = repoCaps(d.repo);
  const body = h("div.lm-card-body.lm-md");
  renderMarkdown(body, card || `_${t("hub.noCard")}_`, {
    onLink: (url) => void app.openLink(url),
  });

  /** @param {import("./hub.js").HubQuant} q */
  const row = (q) => {
    const f = fitting(q.size);
    const target = targetOf(d.repo.id, q.files[0]);
    const have = onDisk.has(target);
    const dl = S.get().downloads.find((x) => x.id === `file:${d.repo.id}:${q.quant}`);
    return h(
      "tr",
      { dataset: { best: q === best ? "1" : undefined } },
      h(
        "td",
        null,
        h("span.desk-badge", null, q.quant),
        q === best
          ? h("span.lm-best", { title: t("hub.bestHint") }, icon("sparkle", "", 12), t("hub.best"))
          : null,
      ),
      h(
        "td",
        null,
        formatBytes(q.size),
        q.parts > 1 ? h("span.lm-muted", null, ` · ${t("hub.parts", { count: q.parts })}`) : null,
      ),
      h(
        "td",
        null,
        f === "unknown" ? "—" : h("span.lm-fit-chip", { dataset: { fit: f } }, FIT_WORDS[f]),
      ),
      h(
        "td.lm-row-actions",
        null,
        have
          ? h("span.lm-have", null, icon("check"), t("hub.have"))
          : dl && dl.state !== "failed"
            ? h(
                "span.lm-muted",
                null,
                dl.state === "done"
                  ? t("downloads.done")
                  : dl.state === "paused"
                    ? t("downloads.paused")
                    : t("hub.downloading"),
              )
            : h(
                "button.desk-btn",
                {
                  type: "button",
                  onClick: () =>
                    app.local.downloads.add({
                      kind: "file",
                      name: q.quant,
                      repo: d.repo.id,
                      // A vision projector comes along, so images work once it loads.
                      files: d.projectors[0] ? [...q.files, d.projectors[0].file] : q.files,
                      quant: q.quant,
                      total: q.size + (d.projectors[0]?.size ?? 0),
                      path: target,
                    }),
                },
                icon("download"),
                t("hub.download"),
              ),
        ollama && q.parts === 1
          ? iconButton("server", t("hub.pullAs", { name: `hf.co/${d.repo.id}:${q.quant}` }), () =>
              app.local.downloads.add({
                kind: "ollama",
                name: `hf.co/${d.repo.id}:${q.quant}`,
                server: ollama.id,
                total: q.size,
              }),
            )
          : null,
      ),
    );
  };

  return h(
    "article.lm-hub-model",
    null,
    h(
      "header.lm-hub-head",
      null,
      h("div.desk-avatar.is-agent.is-lg", { "aria-hidden": "true" }, initials(d.repo.author, 1)),
      h(
        "div.lm-hub-title",
        null,
        h("h2.lm-card-title", null, d.repo.id.split("/")[1]),
        h("span.lm-muted", null, d.repo.author),
      ),
      h("div.lm-head-spacer"),
      h(
        "button.desk-btn.desk-btn-quiet",
        { type: "button", onClick: () => void app.openLink(pageOf(d.repo.id)) },
        icon("globe"),
        "Hugging Face",
      ),
    ),
    h(
      "div.lm-hub-facts",
      null,
      [
        [t("models.column.parameters"), paramWords(d.params)],
        [t("library.fact.arch"), d.arch],
        [t("models.column.context"), d.ctx ? formatContext(d.ctx) : undefined],
        [t("library.fact.license"), d.license],
        [t("hub.downloads"), count(d.repo.downloads)],
        [t("hub.likes"), count(d.repo.likes)],
      ]
        .filter(([, v]) => v)
        .map(([k, v]) =>
          h("div.lm-hub-fact", null, h("span.lm-muted", null, k), h("strong", null, v)),
        ),
      caps.map((c) =>
        h(
          "span.lm-cap-word",
          { dataset: { cap: c } },
          icon(CAPS[c].icon, "", 14),
          t(CAPS[c].label),
        ),
      ),
    ),
    d.base ? h("p.lm-muted.lm-hub-base", null, t("hub.base", { name: d.base })) : null,
    d.repo.gated
      ? errorPanel(document, { text: t("hub.gatedFull"), tone: "attention", icon: "lock" })
      : null,
    d.quants.length
      ? h(
          "div.desk-card.lm-server-card",
          null,
          h(
            "table.desk-table.lm-model-table.lm-quant-table",
            null,
            h(
              "thead",
              null,
              h(
                "tr",
                null,
                ["models.column.quantization", "models.column.size", "hub.column.computer", ""].map(
                  (id) => h("th", null, id && t(id)),
                ),
              ),
            ),
            h("tbody", null, d.quants.map(row)),
          ),
        )
      : h("p.lm-muted", null, t("hub.noFiles")),
    d.quants.length && correction.factor !== 1
      ? h(
          "p.lm-muted.lm-hub-base",
          null,
          app.measure.words.t("measure.corrected", { count: correction.count }),
        )
      : null,
    d.projectors.length
      ? h(
          "p.lm-muted.lm-hub-base",
          null,
          icon("eye"),
          ` ${t("hub.projector", { size: formatBytes(d.projectors[0].size) })}`,
        )
      : null,
    h("details.lm-hub-card", { open: true }, h("summary", null, icon("book"), t("hub.card")), body),
  );
}

/** Where a fresh repository view goes while its details load. */
export const loadingView = () =>
  h("div.lm-hub-loading", null, h("span.lm-spinner"), t("hub.reading"));

/** @param {HTMLElement} el @param {import("@endue-ai/ui").ErrorPanel} failure */
export const errorView = (el, failure) => fill(el, errorPanel(document, failure));
