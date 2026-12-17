// The Networks section: every network with its driver, subnet and gateway, its stack, and the
// containers connected to it; the three built in (bridge, host, none) marked and kept; Create and
// Remove unused in the top bar.

import { button, h, icon, pill } from "./dom.js";
import { ago } from "./format.js";
import { matches, parseQuery } from "./query.js";
import { createTable } from "./table.js";
import { t } from "./words.js";

/** @typedef {import("./parse.js").Network} Network @typedef {import("./studio.js").App} App */

/** @param {App} app */
export function createNetworks(app) {
  let query = parseQuery("");
  const table = createTable({
    label: t("common.networks"),
    keyOf: (n) => n.id,
    sortKey: "name",
    open: (n) => app.open({ kind: "network", id: n.id }),
    menu: (rows, at) =>
      app.overlay.menu(
        [
          ...(rows.length === 1
            ? [
                {
                  label: t("common.open"),
                  icon: /** @type {const} */ ("network"),
                  run: () => app.open({ kind: "network", id: rows[0]?.id ?? "" }),
                },
                /** @type {"-"} */ ("-"),
              ]
            : []),
          {
            label: t("common.remove"),
            icon: "trash",
            danger: true,
            disabled: rows.every((n) => n.builtin),
            run: () => void app.objects.removeNetworks(rows),
          },
        ],
        at,
      ),
    empty: () =>
      h(
        "div.table-empty.desk-empty",
        null,
        icon("network", 28),
        h("b.desk-empty-title", null, t("networks.empty")),
        button({
          label: t("networks.create"),
          icon: "plus",
          onClick: () => app.dialogs.createNetwork(),
        }),
      ),
    columns: [
      {
        key: "name",
        title: t("networks.col.network"),
        sort: (a, b) => Number(b.builtin) - Number(a.builtin) || a.name.localeCompare(b.name),
        cell: (n) =>
          h(
            "div.name-cell",
            null,
            h(`span.image-badge${n.members.length ? "" : ".dangling"}`, null, icon("network", 15)),
            h(
              "div.name-text",
              null,
              h(
                "b",
                null,
                n.name,
                n.builtin ? pill(t("networks.builtIn")) : null,
                n.internal ? pill(t("networks.internal"), "warn") : null,
              ),
              h("small", null, n.project ? t("objects.stack", { name: n.project }) : n.scope),
            ),
          ),
      },
      {
        key: "driver",
        title: t("objects.driver"),
        width: "10%",
        sort: (a, b) => a.driver.localeCompare(b.driver),
        cell: (n) => h("span.mono", null, n.driver),
      },
      {
        key: "subnet",
        title: t("objects.subnet"),
        width: "16%",
        cell: (n) =>
          h(
            "div.status-cell",
            null,
            h("span.mono", null, n.subnet || "–"),
            n.gateway ? h("small", null, t("networks.gateway", { address: n.gateway })) : null,
          ),
      },
      {
        key: "members",
        title: t("common.containers"),
        width: "24%",
        sort: (a, b) => a.members.length - b.members.length,
        cell: (n) =>
          n.members.length
            ? h(
                "div.users",
                null,
                n.members.slice(0, 3).map((m) => h("span.user-chip.plain", null, m.name)),
                n.members.length > 3 ? h("small.muted", null, `+${n.members.length - 3}`) : null,
              )
            : h("span.muted", null, t("common.none")),
      },
      {
        key: "created",
        title: t("common.created"),
        width: "11%",
        sort: (a, b) => b.created - a.created,
        cell: (n) => h("span.muted", null, ago(n.created)),
      },
      {
        key: "actions",
        title: "",
        width: "84px",
        cls: "actions-cell",
        cell: (n) =>
          h(
            "div.row-actions",
            null,
            button({
              label: t("networks.open", { name: n.name }),
              icon: "chevronRight",
              hideLabel: true,
              onClick: () => app.open({ kind: "network", id: n.id }),
            }),
            button({
              label: t("objects.remove", { name: n.name }),
              icon: "trash",
              hideLabel: true,
              kind: "danger-hover",
              disabled: n.builtin,
              onClick: () => void app.objects.removeNetworks([n]),
            }),
          ),
      },
    ],
  });
  const summary = h("div.list-summary");
  const element = h(
    "div.page.list-page",
    null,
    h(
      "div.list-head",
      null,
      h("p.muted.head-note", null, t("networks.note")),
      h("span.grow"),
      summary,
    ),
    table.element,
  );

  const draw = () => {
    const { networks } = app.store.state;
    const unused = networks.filter((n) => !n.builtin && !n.members.length);
    summary.replaceChildren(
      unused.length
        ? button({
            label: t("networks.removeUnused", { count: unused.length }),
            icon: "broom",
            kind: "desk-btn-quiet",
            onClick: () => void app.objects.pruneNetworks(),
          })
        : null,
    );
    table.set([
      {
        key: "",
        title: "",
        rows: networks.filter((n) =>
          matches(
            query,
            [n.name, n.driver, n.subnet, n.project, ...n.members.map((m) => m.name)].join(" "),
            () => undefined,
          ),
        ),
      },
    ]);
  };

  return {
    element,
    title: t("common.networks"),
    get subtitle() {
      return t("networks.subtitle", { count: app.store.state.networks.length });
    },
    tools: () => [
      button({
        label: t("networks.create"),
        icon: "plus",
        kind: "desk-btn-primary",
        onClick: () => app.dialogs.createNetwork(),
      }),
    ],
    /** @param {any} _s @param {Set<string>} changed */
    update(_s, changed) {
      if (changed.has("networks")) draw();
    },
    search(/** @type {string} */ text) {
      query = parseQuery(text);
      draw();
    },
  };
}
