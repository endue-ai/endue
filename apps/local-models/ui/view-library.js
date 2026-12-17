// Models on this computer: this computer's memory, the models the built-in engine has loaded (their
// progress, port, settings, log, eject), the models folders, and every .gguf file in them with what it
// is and whether it fits. A file chosen opens its details and load settings beside the list.
import { fill, h, icon, iconButton, keepFocus } from "./dom.js";
import { isMeasuring, stopButton, verdictCell } from "./measure/panel.js";
import { FIT_WORDS } from "./memory.js";
import { formatBytes, formatContext } from "./models.js";
import { number, t } from "./say.js";
import { loadPanel } from "./view-load.js";

/**
 * @typedef {import("./app.js").App} App
 * @typedef {import("./library.js").LocalModel} LocalModel
 */

/** "24 GB unified memory". @param {import("./memory.js").Memory | undefined} m */
const memoryWords = (m) => {
  if (!m) return t("memory.unknown");
  // Memory is sold in binary gigabytes: 24 GB, not 25.8.
  const gb = (/** @type {number} */ n) => `${Math.round(n / 1024 ** 3)} GB`;
  return m.kind === "unified"
    ? t("memory.unified", { size: gb(m.total) })
    : t("memory.gpu", { size: gb(m.gpu ?? m.total) });
};

/** What an engine says went wrong: ours in the window's language, else as it was said. @param {import("./local.js").EngineView} e */
const engineError = (e) => (e.errorId ? t(e.errorId, e.errorParams ?? {}) : e.error);

/** @param {App} app */
export function libraryView(app) {
  const { S } = app;
  /** @type {string | null} */
  let chosen = null;
  /** @type {Set<string>} */
  const openLogs = new Set();
  const list = h("div.lm-lib-list");
  const detail = h("aside.lm-lib-detail");
  const el = h("div.lm-lib", null, list, detail);

  /** @param {import("./local.js").EngineView} e */
  function engineCard(e) {
    const model = S.get().local.find((m) => m.path === e.path);
    const log = openLogs.has(e.id) ? app.local.logOf(e.id).slice(-60) : [];
    return h(
      "div.desk-card.lm-engine",
      { dataset: { state: e.state } },
      h(
        "div.lm-engine-head",
        null,
        h("span.lm-server-dot", {
          dataset: {
            state: e.state === "ready" ? "online" : e.state === "failed" ? "offline" : "checking",
          },
        }),
        h(
          "div.lm-engine-name",
          null,
          h("strong", null, model?.name ?? e.alias),
          h(
            "span.lm-muted",
            null,
            `${e.measuring ? `${app.measure.words.t("measure.running")} · ` : ""}${t(
              e.config.gpuLayers !== undefined ? "engine.lineGpu" : "engine.line",
              { port: e.port, ctx: formatContext(e.config.ctx), layers: e.config.gpuLayers ?? 0 },
            )}`,
          ),
        ),
        h("div.lm-head-spacer"),
        e.state === "ready" && !e.measuring
          ? h(
              "button.desk-btn.desk-btn-quiet",
              { type: "button", onClick: () => model && void app.local.load(model) },
              icon("chat"),
              t("action.chat"),
            )
          : null,
        iconButton(
          "terminal",
          openLogs.has(e.id) ? t("engine.hideLog") : t("engine.showLog"),
          () => {
            if (openLogs.has(e.id)) openLogs.delete(e.id);
            else openLogs.add(e.id);
            draw();
          },
        ),
        e.state === "failed"
          ? iconButton("x", t("action.dismiss"), () => app.local.dismiss(e.id))
          : e.measuring
            ? stopButton(app)
            : h(
                "button.desk-btn",
                { type: "button", onClick: () => void app.local.eject(e.id) },
                icon("eject"),
                t("action.eject"),
              ),
      ),
      e.state === "starting"
        ? h(
            "div.desk-progress.lm-engine-bar",
            null,
            h("span", { style: { width: `${Math.round((e.progress ?? 0) * 100)}%` } }),
          )
        : null,
      e.error ? h("div.lm-msg-error", null, icon("x"), h("span", null, engineError(e))) : null,
      e.state === "ready" ? app.panels?.of("engine", `${e.id}|${e.alias}`) : null,
      log.length ? h("pre.lm-log", null, log.join("\n")) : null,
    );
  }

  /** @param {LocalModel} m */
  function row(m) {
    const inst = app.local.instanceOf(m.path);
    const { fit } = app.local.fitFor(m, app.local.configFor(m));
    return h(
      "tr",
      {
        dataset: { chosen: chosen === m.path ? "1" : undefined },
        onClick: () => {
          chosen = m.path;
          draw();
        },
      },
      h(
        "td",
        null,
        h(
          "div.lm-model-cell",
          null,
          h("span.lm-pill-dot", {
            dataset: { state: inst?.state === "ready" ? "loaded" : "ready" },
          }),
          h(
            "div",
            null,
            h("div.lm-model-name", null, m.name),
            h(
              "div.lm-picker-id",
              { title: m.path },
              [m.info?.arch, m.repo ?? m.file].filter(Boolean).join(" · "),
            ),
          ),
        ),
      ),
      h("td", null, m.info?.sizeLabel ?? "—"),
      h("td", null, m.info?.quant ? h("span.desk-badge", null, m.info.quant) : "—"),
      h("td", null, formatBytes(m.size)),
      h("td", null, formatContext(m.info?.ctx) || "—"),
      h(
        "td",
        null,
        app.measure
          ? verdictCell(app, m)
          : fit === "unknown"
            ? "—"
            : h("span.lm-fit-chip", { dataset: { fit }, title: FIT_WORDS[fit] }, FIT_WORDS[fit]),
      ),
      h(
        "td.lm-row-actions",
        null,
        m.error
          ? h("span.lm-bad", { title: m.error }, t("library.unreadable"))
          : isMeasuring(app, m.path)
            ? h("span.lm-muted", null, app.measure.words.t("measure.running"))
            : inst
              ? h(
                  "button.desk-btn.desk-btn-quiet",
                  {
                    type: "button",
                    onClick: (/** @type {Event} */ e) => {
                      e.stopPropagation();
                      void app.local.eject(inst.id);
                    },
                  },
                  icon("eject"),
                  t("action.eject"),
                )
              : h(
                  "button.desk-btn",
                  {
                    type: "button",
                    onClick: (/** @type {Event} */ e) => {
                      e.stopPropagation();
                      void app.local.load(m);
                    },
                  },
                  icon("play"),
                  t("action.load"),
                ),
      ),
    );
  }

  /** @param {LocalModel} m */
  function drawDetail(m) {
    const i = m.info;
    const facts = [
      [t("library.fact.arch"), i?.arch],
      [t("models.column.parameters"), i?.sizeLabel],
      [t("models.column.quantization"), i?.quant],
      [
        t("library.fact.trained"),
        i?.ctx ? t("library.fact.tokens", { value: formatContext(i.ctx) }) : undefined,
      ],
      [t("library.fact.layers"), i?.layers],
      [
        t("library.fact.heads"),
        i?.heads && i.kvHeads
          ? t("library.fact.kvHeads", { heads: i.heads, kv: i.kvHeads })
          : i?.heads,
      ],
      [t("library.fact.experts"), i?.experts],
      [t("library.fact.vocab"), i?.vocab ? number(i.vocab) : undefined],
      [t("library.fact.license"), i?.license],
      [t("library.fact.by"), i?.author],
      [
        t("library.fact.file"),
        m.parts ? t("library.fact.parts", { file: m.file, count: m.parts }) : m.file,
      ],
      [t("library.fact.folder"), m.folder],
    ].filter(([, v]) => v !== undefined && v !== "");
    fill(
      detail,
      h(
        "header.lm-lib-detail-head",
        null,
        h(
          "div",
          null,
          h("h2.lm-card-title", null, m.name),
          h("div.lm-muted", null, formatBytes(m.size)),
        ),
        h("div.lm-head-spacer"),
        iconButton("trash", t("library.trash"), async () => {
          await app.local.remove(m);
          chosen = null;
          draw();
        }),
        iconButton("x", t("action.close"), () => {
          chosen = null;
          draw();
        }),
      ),
      h(
        "dl.lm-facts",
        null,
        facts.flatMap(([k, v]) => [h("dt", null, String(k)), h("dd", null, String(v))]),
      ),
      i?.chatTemplate
        ? h(
            "details.lm-template",
            null,
            h("summary", null, t("library.template")),
            h("pre", null, i.chatTemplate),
          )
        : null,
      h("h3.lm-sub", null, t("library.loadSettings")),
      h("div", null, loadPanel(app, m, { onDone: draw })),
    );
  }

  async function pickFolder() {
    const answer = await app.store.bridge
      .call("dialog.open", { kind: "folders", title: t("library.folderDialog") })
      .catch(() => undefined);
    const path = answer?.paths?.[0];
    if (path) await app.local.addFolder(path);
  }

  function draw() {
    const { local, engines, memory, folders, libraryScanning } = S.get();
    const total = local.reduce((sum, m) => sum + m.size, 0);
    fill(
      list,
      h(
        "div.lm-lib-top",
        null,
        h(
          "div.desk-card.lm-stat",
          null,
          h("span.lm-stat-value", null, icon("cpu"), memoryWords(memory)),
          h(
            "span.lm-stat-label",
            null,
            memory?.kind === "unified" ? t("library.stat.unified") : t("library.stat.gpu"),
          ),
        ),
        h(
          "div.desk-card.lm-stat",
          null,
          h("span.lm-stat-value", null, String(local.length)),
          h(
            "span.lm-stat-label",
            null,
            t("library.stat.files", { size: formatBytes(total) || "0 B" }),
          ),
        ),
        h(
          "div.desk-card.lm-stat",
          null,
          h("span.lm-stat-value", null, String(engines.filter((e) => e.state === "ready").length)),
          h("span.lm-stat-label", null, t("library.stat.loaded")),
        ),
      ),
      engines.length ? h("section.lm-engines", null, engines.map(engineCard)) : null,
      h(
        "div.lm-folders",
        null,
        h("span.lm-muted", null, t("library.folders")),
        h(
          "span.lm-folder-chip",
          { title: t("library.ownFolder") },
          icon("folder"),
          "~/.endue/local-models/models",
        ),
        folders.map((f) =>
          h(
            "span.lm-folder-chip",
            null,
            icon("folder"),
            f,
            iconButton(
              "x",
              t("library.stopLooking", { folder: f }),
              () => void app.local.removeFolder(f),
            ),
          ),
        ),
        h(
          "button.desk-btn.desk-btn-quiet",
          { type: "button", onClick: () => void pickFolder() },
          icon("plus"),
          t("library.addFolder"),
        ),
        h("div.lm-head-spacer"),
        h(
          "button.desk-btn.desk-btn-quiet",
          { type: "button", disabled: libraryScanning, onClick: () => void app.local.scan() },
          icon("refresh"),
          libraryScanning ? t("library.looking") : t("action.lookAgain"),
        ),
      ),
      local.length
        ? h(
            "div.desk-card.lm-server-card.lm-table-scroll",
            null,
            h(
              "table.desk-table.lm-model-table.lm-lib-table",
              null,
              h(
                "thead",
                null,
                h(
                  "tr",
                  null,
                  [
                    "models.column.model",
                    "models.column.size",
                    "models.column.quantization",
                    "library.column.disk",
                    "models.column.context",
                    "library.column.memory",
                    "",
                  ].map((id) => h("th", null, id && t(id))),
                ),
              ),
              h("tbody", null, local.map(row)),
            ),
          )
        : h(
            "div.desk-card.lm-lib-empty",
            null,
            h("div.lm-empty-mark", null, icon("cube", "", 20)),
            h(
              "h2.lm-card-title",
              null,
              libraryScanning ? t("library.scanning") : t("library.none"),
            ),
            h("p.lm-muted", null, t("library.noneHint")),
          ),
    );
    const m = local.find((x) => x.path === chosen);
    el.dataset.detail = m ? "1" : "";
    if (m) drawDetail(m);
    else detail.replaceChildren();
  }

  /** @type {(keyof import("./state.js").State)[]} */
  const keys = ["local", "engines", "memory", "folders", "libraryScanning"];
  S.on([...keys, "measurements", "measuring", "measureError"], () => keepFocus(draw));
  draw();
  return { el };
}
