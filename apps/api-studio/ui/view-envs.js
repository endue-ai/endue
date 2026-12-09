// Environments in the window: the picker at the tab strip's end (the colour and name of the
// environment the request's collection uses), the Variables look that lists every name in reach
// and which scope wins, and the Environments panel with each collection's environments and the
// globals.

import { button, h, icon } from "./dom.js";
import { ask, showMenu } from "./menu.js";
import { DYNAMIC, scopeLabel } from "./vars.js";
import { addRail, panelHead } from "./view-side.js";
import { t } from "./words.js";

/**
 * @typedef {import("./studio.js").Studio} Studio
 * @typedef {import("./app.js").Tab} Tab
 */

/** The picker: a function that draws it again and gives its element. @param {Studio} S */
export function envPicker(S) {
  const root = h("div.as-envbar");
  const draw = () => {
    const tab = S.app.current();
    const coll = S.envs.collOf(tab) ?? (tab?.ref ? undefined : S.collections.list[0]);
    const env = S.envs.activeEnv(coll);
    if (!coll) {
      root.replaceChildren();
      return root;
    }
    const pick = h(
      `button.desk-btn.as-envpick${env ? "" : ".is-none"}`,
      {
        type: "button",
        title: t("env.of", { name: coll.name }),
        onClick: () =>
          showMenu(
            [
              { heading: coll.name },
              {
                label: t("env.none"),
                checked: !env,
                run: () => S.envs.use(coll, undefined),
              },
              ...coll.envs.map((e) => ({
                label: e.name,
                checked: env?.path === e.path,
                className: `env-item env-${e.color ?? "gray"}`,
                run: () => S.envs.use(coll, e.name),
              })),
              "-",
              ...(env
                ? [
                    {
                      label: t("env.editNamed", { name: env.name }),
                      icon: /** @type {const} */ ("edit"),
                      run: () => S.openEnv(coll, env),
                    },
                  ]
                : []),
              {
                label: t("env.new"),
                icon: /** @type {const} */ ("plus"),
                run: () => S.newEnv(coll),
              },
              {
                label: t("env.globals"),
                icon: /** @type {const} */ ("globe"),
                run: () => S.openGlobals(),
              },
            ],
            pick,
            { width: 230 },
          ),
      },
      h(`span.as-env-dot.env-${env ? (env.color ?? "gray") : "none"}`),
      h("span.label", null, env?.name ?? t("env.none")),
      icon("chevronDown", 13),
    );
    const look = button({
      label: t("vars.reach"),
      icon: "eye",
      hideLabel: true,
      kind: "as-look",
      onClick: (e) =>
        tab ? showLook(S, tab, /** @type {Element} */ (e.currentTarget)) : undefined,
    });
    root.replaceChildren(look, pick);
    return root;
  };
  S.app.on("env", draw);
  S.app.on("tab", draw);
  S.app.on("collections", draw);
  return draw;
}

/** Every variable in reach of a tab: name, value, where it comes from, whether a narrower scope hides it. @param {Studio} S @param {Tab} tab @param {Element} at */
function showLook(S, tab, at) {
  const scopes = S.scopes(tab);
  const seen = new Set();
  const rows = [];
  for (const s of scopes)
    for (const [key, value] of s.values) {
      const hidden = seen.has(key);
      seen.add(key);
      const secret = s.secret?.has(key);
      rows.push(
        h(
          `div.as-look-row${hidden ? ".is-hidden" : ""}`,
          null,
          h("span.as-look-name", null, key),
          h(
            "span.as-look-value",
            { title: secret ? "" : value },
            secret ? (value ? "••••••••" : t("vars.notSet")) : value || t("vars.empty"),
          ),
          h(`span.as-look-scope.sc-${s.name}`, null, scopeLabel(s.name, s.label)),
        ),
      );
    }
  const box = h(
    "div.as-look",
    null,
    h(
      "div.as-look-head",
      null,
      h("strong", null, t("vars.reach")),
      h("span.as-hint", null, t("vars.reachHint")),
    ),
    rows.length ? h("div.as-look-list", null, ...rows) : h("p.as-hint", null, t("vars.reachNone")),
    h(
      "div.as-look-dyn",
      null,
      h("span.as-hint", null, t("vars.fresh")),
      ...Object.keys(DYNAMIC)
        .slice(0, 6)
        .map((k) => h("code", null, `{{${k}}}`)),
      h("span.as-hint", null, "…"),
    ),
  );
  showMenu([], at, { className: "as-look-menu" }).append(box);
}

/** @param {Studio} S */
function envPanel(S) {
  const list = h("div.as-side-list");
  const draw = () => {
    const out = [];
    for (const coll of S.collections.list) {
      const activeEnv = S.envs.activeEnv(coll);
      out.push(
        h(
          "div.as-side-group.as-env-group",
          null,
          h("span", null, coll.name),
          button({
            label: t("env.newIn", { name: coll.name }),
            icon: "plus",
            hideLabel: true,
            kind: "as-node-more",
            onClick: () => S.newEnv(coll),
          }),
        ),
      );
      if (!coll.envs.length) out.push(h("div.as-tree-empty", null, t("env.noneYet")));
      for (const env of coll.envs) {
        const on = activeEnv?.path === env.path;
        out.push(
          h(
            `div.as-node.desk-row.as-env-row${S.app.current()?.ref?.path === env.path ? ".is-selected" : ""}`,
            {
              role: "button",
              tabindex: "0",
              onClick: () => S.openEnv(coll, env),
              onContextmenu: (/** @type {MouseEvent} */ e) => {
                e.preventDefault();
                showMenu(
                  [
                    {
                      label: t(on ? "env.stop" : "env.use"),
                      icon: "check",
                      run: () => S.envs.use(coll, on ? undefined : env.name),
                    },
                    { label: t("env.edit"), icon: "edit", run: () => S.openEnv(coll, env) },
                    { label: t("env.duplicate"), icon: "copy", run: () => S.newEnv(coll, env) },
                  ],
                  { x: e.clientX, y: e.clientY },
                );
              },
            },
            h(`span.as-env-dot.env-${env.color ?? "gray"}`),
            h("span.as-node-name", null, env.name),
            h("span.as-env-count", null, `${env.vars.length}`),
            on ? h("span.as-env-on", null, t("env.inUse")) : null,
          ),
        );
      }
    }
    out.push(h("div.as-side-group", null, t("env.thisDesk")));
    out.push(
      h(
        `div.as-node.desk-row.as-env-row${S.app.current()?.ref?.path === "globals" ? ".is-selected" : ""}`,
        { role: "button", tabindex: "0", onClick: () => S.openGlobals() },
        h("span.as-node-icon", null, icon("globe", 15)),
        h("span.as-node-name", null, t("env.globals")),
        h("span.as-env-count", null, `${S.envs.globals.length}`),
      ),
    );
    if (!S.collections.list.length)
      out.unshift(
        h("div.as-side-empty", null, icon("environments", 22), h("p", null, t("env.openFirst"))),
      );
    list.replaceChildren(...out);
  };
  draw();
  return {
    el: h("div.as-panel", null, panelHead(t("rail.environments")), list),
    redraw: draw,
    topics: /** @type {import("./app.js").Topic[]} */ (["env", "collections", "tab"]),
  };
}

addRail({
  id: "environments",
  label: "rail.environments",
  icon: "environments",
  order: 20,
  draw: envPanel,
});

/** Ask a new environment's name. @param {string} [from] */
export const askEnvName = (from) =>
  ask(
    from ? t("env.duplicateNamed", { name: from }) : t("env.newTitle"),
    t("coll.name"),
    from ? t("request.copyName", { name: from }) : "",
    t("coll.create"),
  );
