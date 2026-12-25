// The Details tab: what a container is made of, in cards: how it runs (image, command, user,
// folder, restart policy), its ports, environment (secret-looking values masked until shown), mounts,
// networks and labels. The Processes tab (`docker top`) is here too.

import { button, h, icon } from "./dom.js";
import { failedPart } from "./errors.js";
import { ago, short } from "./format.js";
import { portUrl } from "./model.js";
import { objectRef } from "./refs.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App @typedef {import("./parse.js").Container} Container */

const SECRET = /pass|secret|token|key|credential|auth|private|cert|dsn|database_url|_url$/i;

/** A list of label and value rows. @param {Array<[string, import("./dom.js").Child | import("./dom.js").Child[]]>} rows */
export function facts(rows) {
  return h(
    "dl.facts",
    null,
    rows
      .filter(([, v]) => v !== "" && v !== null && v !== undefined)
      .flatMap(([k, v]) => [h("dt", null, k), h("dd", null, v)]),
  );
}

/** @param {App} app @param {Container} c */
export function createDetailsView(app, c) {
  let reveal = false;
  const envCard = h("article.card");
  const drawEnv = () => {
    const rows = c.env.map((e) => {
      const eq = e.indexOf("=");
      return [eq < 0 ? e : e.slice(0, eq), eq < 0 ? "" : e.slice(eq + 1)];
    });
    envCard.replaceChildren(
      h(
        "header.card-head",
        null,
        h("h2", null, t("tab.environment")),
        h("span.card-sub", null, String(rows.length)),
        button({
          label: reveal ? t("tab.hideSecrets") : t("tab.showSecrets"),
          icon: reveal ? "lock" : "eye",
          kind: "desk-btn-quiet link",
          onClick: () => {
            reveal = !reveal;
            drawEnv();
          },
        }),
      ),
      h(
        "div.kv-list",
        null,
        rows.map(([k = "", v = ""]) => {
          const hidden = !reveal && SECRET.test(k);
          return h(
            "div.kv",
            null,
            h("span.kv-key.mono", null, k),
            h(`span.kv-value.mono${hidden ? ".masked" : ""}`, null, hidden ? "••••••••" : v),
            button({
              label: t("tab.copyKey", { name: k }),
              icon: "copy",
              hideLabel: true,
              onClick: () => void app.act.copy(v, k),
            }),
          );
        }),
      ),
    );
  };
  drawEnv();

  const run = h(
    "article.card",
    null,
    h("header.card-head", null, h("h2", null, t("tab.howItRuns"))),
    facts([
      [
        t("common.image"),
        h(
          "button.desk-btn.desk-btn-quiet.cell-link",
          { type: "button", onClick: () => app.open({ kind: "image", id: c.imageId }) },
          c.image,
        ),
      ],
      [t("tab.imageId"), h("span.mono", null, short(c.imageId))],
      [
        t("tab.containerId"),
        h(
          "span.mono.copyable",
          null,
          c.id.slice(0, 24),
          "…",
          button({
            label: t("container.copyId"),
            icon: "copy",
            hideLabel: true,
            onClick: () => void app.act.copy(c.id, t("container.theId")),
          }),
        ),
      ],
      [t("common.command"), h("code", null, c.command || "–")],
      [t("tab.entrypoint"), c.entrypoint.length ? h("code", null, c.entrypoint.join(" ")) : ""],
      [t("tab.folder"), c.workdir],
      [t("tab.user"), c.user || t("tab.rootOfImage")],
      [t("tab.restartPolicy"), c.restartPolicy || "no"],
      [t("tab.restarts"), c.restarts ? String(c.restarts) : ""],
      [t("common.created"), ago(c.created)],
      [t("tab.started"), c.startedAt ? ago(c.startedAt) : t("tab.never")],
      [t("tab.platform"), c.platform],
      [
        t("tab.stack"),
        c.project
          ? h(
              "button.desk-btn.desk-btn-quiet.cell-link",
              { type: "button", onClick: () => app.open({ kind: "project", id: c.project }) },
              `${c.project} · ${c.service}`,
            )
          : "",
      ],
    ]),
  );

  const ports = h(
    "article.card",
    null,
    h("header.card-head", null, h("h2", null, t("common.ports"))),
    c.ports.length || c.exposed.length
      ? h(
          "div.kv-list",
          null,
          c.ports.map((p) =>
            h(
              "div.kv",
              null,
              h("span.kv-key.mono", null, `${p.container}/${p.proto}`),
              h("span.kv-value.mono", null, `${p.ip || "0.0.0.0"}:${p.host}`),
              button({
                label: t("containers.openUrl", { url: portUrl(p) }),
                icon: "external",
                hideLabel: true,
                onClick: () => void app.act.browse(portUrl(p)),
              }),
            ),
          ),
          c.exposed
            .filter((e) => !c.ports.some((p) => `${p.container}/${p.proto}` === e))
            .map((e) =>
              h(
                "div.kv",
                null,
                h("span.kv-key.mono", null, e),
                h("span.kv-value.muted", null, t("tab.notPublished")),
              ),
            ),
        )
      : h("p.card-empty", null, icon("info"), t("tab.noPorts")),
  );

  const mounts = h(
    "article.card",
    null,
    h(
      "header.card-head",
      null,
      h("h2", null, t("tab.mounts")),
      h("span.card-sub", null, String(c.mounts.length)),
    ),
    c.mounts.length
      ? h(
          "div.kv-list",
          null,
          c.mounts.map((m) =>
            h(
              "div.kv.mount",
              null,
              h("span.kv-key.mono", null, m.destination),
              h(
                "span.kv-value",
                null,
                h("span.pill", null, m.type),
                " ",
                m.type === "volume"
                  ? h(
                      "button.desk-btn.desk-btn-quiet.cell-link.inline",
                      { type: "button", onClick: () => app.open({ kind: "volume", id: m.name }) },
                      m.name,
                    )
                  : h("span.mono", null, m.source),
                m.rw ? "" : h("span.pill.warn", null, t("tab.readOnly")),
              ),
            ),
          ),
        )
      : h("p.card-empty", null, icon("info"), t("tab.noMounts")),
  );

  const networks = h(
    "article.card",
    null,
    h("header.card-head", null, h("h2", null, t("common.networks"))),
    c.networks.length
      ? h(
          "div.kv-list",
          null,
          c.networks.map((n) =>
            h(
              "div.kv",
              null,
              h("span.kv-key", null, n.name),
              h(
                "span.kv-value.mono",
                null,
                [n.ip, n.aliases.length ? t("tab.aliases", { list: n.aliases.join(", ") }) : ""]
                  .filter(Boolean)
                  .join(" · ") || "–",
              ),
            ),
          ),
        )
      : h(
          "p.card-empty",
          null,
          icon("info"),
          c.state === "running" ? t("tab.noNetwork") : t("tab.noAddress"),
        ),
  );

  const labels = Object.entries(c.labels);
  const labelCard = h(
    "article.card",
    null,
    h(
      "header.card-head",
      null,
      h("h2", null, t("tab.labels")),
      h("span.card-sub", null, String(labels.length)),
    ),
    labels.length
      ? h(
          "div.kv-list",
          null,
          labels.map(([k, v]) =>
            h("div.kv", null, h("span.kv-key.mono", null, k), h("span.kv-value.mono", null, v)),
          ),
        )
      : h("p.card-empty", null, icon("info"), t("tab.noLabels")),
  );

  const element = h(
    "section.details-view",
    null,
    h("div.details-col", null, run, ports, networks),
    h("div.details-col", null, envCard, mounts, labelCard),
  );
  return { element, dispose() {} };
}

/** @param {App} app @param {Container} c */
export function createTopView(app, c) {
  const body = h("div.top-host");
  const element = h("section.top-view", null, body);
  /** @type {ReturnType<typeof setInterval> | undefined} */
  let timer;
  const read = async () => {
    if (c.state !== "running") {
      body.replaceChildren(
        h("div.preview-empty", null, icon("pulse", 28), h("p", null, t("tab.noProcesses"))),
      );
      return;
    }
    try {
      const { stdout } = await app.docker(["top", "--", objectRef(c.id)], { timeoutMs: 10_000 });
      const [head = "", ...rows] = stdout.split("\n").filter((l) => l.trim());
      const cols = head.trim().split(/\s+/);
      body.replaceChildren(
        h(
          "table.dtable.top-table",
          null,
          h(
            "thead",
            null,
            h(
              "tr",
              null,
              cols.map((col) => h("th", null, col)),
            ),
          ),
          h(
            "tbody",
            null,
            rows.map((row) => {
              const parts = row.trim().split(/\s+/);
              const cells = [
                ...parts.slice(0, cols.length - 1),
                parts.slice(cols.length - 1).join(" "),
              ];
              return h(
                "tr",
                null,
                cells.map((cell, i) => h(`td${i === cells.length - 1 ? ".mono" : ""}`, null, cell)),
              );
            }),
          ),
        ),
      );
    } catch (error) {
      body.replaceChildren(failedPart(error, t("tab.processesFailed"), () => void read()));
    }
  };
  void read();
  timer = setInterval(() => {
    if (document.visibilityState !== "hidden") void read();
  }, 5000);
  return { element, dispose: () => clearInterval(timer) };
}
