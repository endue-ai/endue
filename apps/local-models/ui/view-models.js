// My models: the model files on this computer, what was measured of them, every server answering and
// every model it has, with what each is and can do, and a way to add a server the window does not find
// by itself (another port, a computer on the network).
import { errorPanel } from "@endue-ai/ui";
import { fill, h, icon, iconButton, keepFocus } from "./dom.js";
import { measurementsView } from "./measure/view.js";
import { formatBytes, formatContext, modelKey } from "./models.js";
import { failed, t } from "./say.js";
import { libraryView } from "./view-library.js";
import { capBadges } from "./view-picker.js";

/** @typedef {import("./app.js").App} App */

/** @param {App} app */
export function modelsView(app) {
  const { S } = app;
  const body = h("div.lm-page-body");
  const library = libraryView(app);
  const measurements = app.measure ? measurementsView(app) : undefined;
  /** @type {"local" | "servers" | "measurements"} */
  let tab = "local";
  const tabs = h("div.desk-tabs.lm-page-tabs", { role: "tablist" });
  const drawTabs = () => {
    fill(
      tabs,
      [
        ["local", t("models.tab.local"), "cpu"],
        ["servers", t("models.tab.servers"), "server"],
        ...(measurements ? [["measurements", app.measure.words.t("measure.tab"), "gauge"]] : []),
      ].map(([id, label, ic]) =>
        h(
          "button.desk-tab",
          {
            type: "button",
            role: "tab",
            "aria-selected": tab === id ? "true" : "false",
            onClick: () => {
              tab = /** @type {typeof tab} */ (id);
              drawTabs();
            },
          },
          icon(/** @type {any} */ (ic)),
          label,
        ),
      ),
    );
    library.el.hidden = tab !== "local";
    body.hidden = tab !== "servers";
    if (measurements) measurements.el.hidden = tab !== "measurements";
  };
  const title = h("h1.lm-page-title.desk-header-title");
  const sub = h("p.lm-page-sub.desk-header-desc");
  const again = h("span");
  const el = h(
    "section.lm-page",
    null,
    h(
      "header.lm-page-head.desk-header",
      null,
      h("div.desk-header-text", null, title, sub),
      h(
        "div.desk-header-actions",
        null,
        h(
          "button.desk-btn.desk-btn-quiet",
          {
            type: "button",
            onClick: () => {
              void app.scan();
              void app.local.scan();
            },
          },
          icon("refresh"),
          again,
        ),
      ),
    ),
    tabs,
    library.el,
    body,
    measurements?.el,
  );
  const form = addServerForm(app);
  const words = () => {
    title.textContent = t("models.title");
    sub.textContent = t("models.sub");
    again.textContent = t("action.lookAgain");
    drawTabs();
  };
  words();
  S.on(["language"], words);

  function draw() {
    const { servers, models, scanning, selected } = S.get();
    const total = models.length;
    const bytes = models.reduce((sum, m) => sum + (m.size ?? 0), 0);
    fill(
      body,
      h(
        "div.lm-summary",
        null,
        h(
          "div.desk-card.lm-stat",
          null,
          h(
            "span.lm-stat-value",
            null,
            String(servers.filter((s) => s.status === "online").length),
          ),
          h("span.lm-stat-label", null, t("models.stat.servers")),
        ),
        h(
          "div.desk-card.lm-stat",
          null,
          h("span.lm-stat-value", null, String(total)),
          h("span.lm-stat-label", null, t("models.stat.models")),
        ),
        h(
          "div.desk-card.lm-stat",
          null,
          h("span.lm-stat-value", null, String(models.filter((m) => m.loaded).length)),
          h("span.lm-stat-label", null, t("state.inMemory")),
        ),
        h(
          "div.desk-card.lm-stat",
          null,
          h("span.lm-stat-value", null, formatBytes(bytes) || "—"),
          h("span.lm-stat-label", null, t("state.onDisk")),
        ),
      ),
      servers.length
        ? servers.map((server) => {
            const mine = models.filter((m) => m.serverId === server.id);
            return h(
              "section.desk-card.lm-server-card",
              { dataset: { state: server.status } },
              h(
                "header.lm-server-head",
                null,
                h("span.lm-server-dot", { dataset: { state: server.status } }),
                h(
                  "div.lm-server-name",
                  null,
                  h("strong", null, server.label),
                  h("span.lm-muted", null, server.baseUrl),
                ),
                server.version ? h("span.desk-badge", null, server.version) : null,
                h("div.lm-head-spacer"),
                server.added && server.status !== "online"
                  ? iconButton("refresh", t("models.retry"), async () => {
                      if (await app.allowServer(server)) await app.scan();
                      else app.toast(t("models.declined"), "error");
                    })
                  : null,
                server.added
                  ? iconButton("trash", t("models.forget"), () => void removeServer(app, server.id))
                  : null,
              ),
              server.status !== "online"
                ? h("p.lm-muted.lm-server-note", null, t("models.notAnswering"))
                : mine.length
                  ? h(
                      "div.lm-table-scroll",
                      null,
                      h(
                        "table.desk-table.lm-model-table",
                        null,
                        h(
                          "thead",
                          null,
                          h(
                            "tr",
                            null,
                            [
                              "models.column.model",
                              "models.column.parameters",
                              "models.column.quantization",
                              "models.column.size",
                              "models.column.context",
                              "models.column.can",
                              "",
                            ].map((id) => h("th", null, id && t(id))),
                          ),
                        ),
                        h(
                          "tbody",
                          null,
                          mine.flatMap((m) => [
                            h(
                              "tr",
                              { dataset: { current: modelKey(m) === selected ? "1" : undefined } },
                              h(
                                "td",
                                null,
                                h(
                                  "div.lm-model-cell",
                                  null,
                                  h("span.lm-pill-dot", {
                                    dataset: { state: m.loaded ? "loaded" : "ready" },
                                    title: m.loaded ? t("state.inMemory") : t("state.onDisk"),
                                  }),
                                  h(
                                    "div",
                                    null,
                                    h("div.lm-model-name", null, m.name),
                                    h("div.lm-picker-id", null, m.id),
                                  ),
                                ),
                              ),
                              h("td", null, m.params ?? "—"),
                              h("td", null, m.quant ? h("span.desk-badge", null, m.quant) : "—"),
                              h("td", null, formatBytes(m.size) || "—"),
                              h("td", null, formatContext(m.ctx) || "—"),
                              h("td", null, h("span.lm-picker-caps", null, capBadges(m))),
                              h(
                                "td.lm-row-actions",
                                null,
                                m.caps.includes("embedding")
                                  ? null
                                  : h(
                                      "button.desk-btn.desk-btn-quiet",
                                      {
                                        type: "button",
                                        onClick: () => {
                                          app.choose(modelKey(m));
                                          app.newChat(modelKey(m));
                                        },
                                      },
                                      icon("chat"),
                                      t("action.chat"),
                                    ),
                              ),
                            ),
                            m.loaded && app.panels
                              ? h(
                                  "tr.lm-live-row",
                                  null,
                                  h("td", { colspan: 7 }, app.panels.of("server", modelKey(m))),
                                )
                              : null,
                          ]),
                        ),
                      ),
                    )
                  : server.error === undefined
                    ? h("p.lm-muted.lm-server-note", null, t("models.noModels"))
                    : errorPanel(document, {
                        ...failed(t("models.notListed"), server.error),
                        look: "compact",
                        retry: () => void app.scan(),
                      }),
            );
          })
        : h(
            "div.desk-card.lm-server-card",
            null,
            h(
              "p.lm-muted.lm-server-note",
              null,
              scanning ? t("shell.scanning") : t("models.noServers"),
            ),
          ),
      form,
    );
  }

  S.on(["servers", "models", "scanning", "selected"], () => keepFocus(draw));
  draw();
  return { el };
}

/** @param {App} app @param {string} id */
async function removeServer(app, id) {
  const saved = /** @type {import("./servers.js").ServerSpec[]} */ (
    (await app.store.get("servers")) ?? []
  );
  await app.store.set(
    "servers",
    saved.filter((s) => `${s.host.toLowerCase()}:${s.port}` !== id),
  );
  await app.reloadServers();
}

/** A server the window does not find by itself: an address, its kind, a key when it needs one. @param {App} app */
function addServerForm(app) {
  const address = /** @type {HTMLInputElement} */ (h("input.desk-field"));
  const kindFindOut = h("option", { value: "" });
  const kindOpenAI = h("option", { value: "openai" });
  const addTitle = h("span");
  const addHint = h("span");
  const addLabel = h("span");
  const kind = /** @type {HTMLSelectElement} */ (
    h(
      "select.desk-field",
      null,
      kindFindOut,
      h("option", { value: "ollama" }, "Ollama"),
      kindOpenAI,
    )
  );
  const key = /** @type {HTMLInputElement} */ (
    h("input.desk-field", {
      type: "password",
    })
  );
  const note = h("span.lm-muted");
  const words = () => {
    address.placeholder = t("models.add.address");
    address.setAttribute("aria-label", t("models.add.addressLabel"));
    kind.setAttribute("aria-label", t("models.add.kind"));
    kindFindOut.textContent = t("models.add.findOut");
    kindOpenAI.textContent = t("models.add.openai");
    key.placeholder = t("models.add.key");
    key.setAttribute("aria-label", t("models.add.keyLabel"));
    addTitle.textContent = t("models.add.title");
    addHint.textContent = t("models.add.hint");
    addLabel.textContent = t("action.add");
  };
  words();
  app.S.on(["language"], words);
  const add = async () => {
    const m = /^(?:https?:\/\/)?([a-zA-Z0-9.-]+):(\d{1,5})\/?$/.exec(address.value.trim());
    if (!m) {
      fill(note, t("models.add.format"));
      return;
    }
    const spec = {
      host: m[1],
      port: Number(m[2]),
      ...(kind.value ? { kind: /** @type {any} */ (kind.value) } : {}),
      ...(key.value ? { apiKey: key.value } : {}),
    };
    const allowed = await app.allowServer(spec);
    const saved = /** @type {import("./servers.js").ServerSpec[]} */ (
      (await app.store.get("servers")) ?? []
    );
    await app.store.set("servers", [
      ...saved.filter((s) => !(s.host === spec.host && s.port === spec.port)),
      spec,
    ]);
    address.value = "";
    key.value = "";
    fill(note, allowed ? "" : t("models.add.declined"));
    await app.reloadServers();
  };
  return h(
    "section.desk-card.lm-add-server",
    null,
    h("h2.lm-card-title", null, icon("plus"), addTitle),
    h("p.lm-muted", null, addHint),
    h(
      "div.lm-form-row",
      null,
      address,
      kind,
      key,
      h(
        "button.desk-btn.desk-btn-primary",
        { type: "button", onClick: () => void add() },
        addLabel,
      ),
      note,
    ),
  );
}
