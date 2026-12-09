// One container's page: a header with its state, image, stack, ports and buttons, what is wrong with
// it (and a diagnosis by AI), then tabs: Logs, Stats, Files, Exec, Processes, Details, Inspect. A
// tab is made when it shows; a change of state remakes the tabs that depend on it.

import { button, dot, h, icon, pill } from "./dom.js";
import { ago, short } from "./format.js";
import { createInspectView } from "./json-tree.js";
import { containerMenu } from "./menus.js";
import { dotState, portUrl, problemOf, since, stateLabel } from "./model.js";
import { createDetailsView, createTopView } from "./tab-details.js";
import { createExecView } from "./tab-exec.js";
import { containerSource, createFilesView } from "./tab-files.js";
import { createLogView } from "./tab-logs.js";
import { createStatsView } from "./tab-stats.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App @typedef {import("./parse.js").Container} Container */

const TABS = /** @type {const} */ ([
  ["logs", "common.logs", "logs"],
  ["stats", "common.stats", "chart"],
  ["files", "common.files", "folder"],
  ["exec", "tab.exec", "terminal"],
  ["top", "tab.processes", "pulse"],
  ["details", "common.details", "info"],
  ["inspect", "common.inspect", "eye"],
]);

/** @param {App} app @param {{ id: string, tab?: string }} target */
export function createContainerPage(app, target, kept = null) {
  const find = () =>
    app.store.state.containers.find((c) => c.id === target.id || c.name === target.id);
  let c = find();
  const prefs = app.prefs("container", { tab: "logs" });
  let tab = kept?.tab ?? target.tab ?? prefs.tab;
  /** @type {{ element: HTMLElement, dispose(): void } | null} */
  let view = null;
  let shownState = c?.state ?? "";

  const hero = h("section.hero");
  const problem = h("div.problem", { hidden: true, role: "alert" });
  const tabs = h("nav.desk-tabs.detail-tabs", {
    role: "tablist",
    "aria-label": t("container.label"),
  });
  const host = h("div.tab-host");
  const element = h("div.page.detail-page", null, hero, problem, tabs, host);

  const drawHero = () => {
    if (!c) {
      hero.replaceChildren(
        h(
          "div.gone",
          null,
          icon("container", 28),
          h("b", null, t("container.gone")),
          button({
            label: t("container.backToContainers"),
            icon: "arrowLeft",
            onClick: () => app.back(),
          }),
        ),
      );
      return;
    }
    const x = c;
    const ops = [{ id: x.id, name: x.name, state: x.state }];
    const running = x.state === "running";
    hero.replaceChildren(
      h(
        "div.hero-top",
        null,
        button({
          label: t("common.containers"),
          icon: "arrowLeft",
          kind: "desk-btn-quiet back",
          onClick: () => app.back(),
        }),
        h("span.grow"),
        h(
          "div.hero-actions",
          null,
          running
            ? button({
                label: t("common.stop"),
                icon: "stop",
                onClick: () => app.act.container("stop", ops),
              })
            : x.state === "paused"
              ? button({
                  label: t("container.resume"),
                  icon: "play",
                  onClick: () => app.act.container("unpause", ops),
                })
              : button({
                  label: t("common.start"),
                  icon: "play",
                  kind: "desk-btn-primary",
                  onClick: () => app.act.container("start", ops),
                }),
          button({
            label: t("common.restart"),
            icon: "restart",
            onClick: () => app.act.container("restart", ops),
          }),
          running
            ? button({
                label: t("common.pause"),
                icon: "pause",
                onClick: () => app.act.container("pause", ops),
              })
            : null,
          running
            ? button({
                label: t("container.terminal"),
                icon: "terminal",
                onClick: () => app.act.shell(x),
              })
            : null,
          running && x.ports[0]
            ? button({
                label: t("common.open"),
                icon: "external",
                onClick: () => app.act.browse(portUrl(/** @type {any} */ (x.ports[0]))),
              })
            : null,
          button({
            label: t("container.more"),
            icon: "more",
            hideLabel: true,
            onClick: (e) => containerMenu(app, [x], /** @type {HTMLElement} */ (e.currentTarget)),
          }),
          button({
            label: t("common.remove"),
            icon: "trash",
            hideLabel: true,
            kind: "danger-hover",
            onClick: () => void app.act.container("remove", ops).then((ok) => ok && app.back()),
          }),
        ),
      ),
      h(
        "div.hero-main",
        null,
        h(`span.hero-icon.st-${dotState(x)}`, null, icon("container", 26)),
        h(
          "div.hero-text",
          null,
          h(
            "h2",
            null,
            x.name,
            " ",
            pill(
              stateLabel(x),
              problemOf(x)
                ? problemOf(x)?.level === "danger"
                  ? "bad"
                  : "warn"
                : running
                  ? "ok"
                  : "",
            ),
          ),
          h(
            "p.hero-meta",
            null,
            h(
              "button.desk-btn.desk-btn-quiet.cell-link.inline",
              { type: "button", onClick: () => app.open({ kind: "image", id: x.imageId }) },
              icon("image", 13),
              x.image,
            ),
            h("span.meta-sep", null, "·"),
            h(
              "button.desk-btn.desk-btn-quiet.cell-link.inline.mono",
              {
                type: "button",
                title: t("container.copyId"),
                onClick: () => app.act.copy(x.id, t("container.theId")),
              },
              short(x.id),
              icon("copy", 12),
            ),
            x.project
              ? [
                  h("span.meta-sep", null, "·"),
                  h(
                    "button.desk-btn.desk-btn-quiet.cell-link.inline",
                    { type: "button", onClick: () => app.open({ kind: "project", id: x.project }) },
                    icon("stack", 13),
                    `${x.project} / ${x.service}`,
                  ),
                ]
              : null,
            h("span.meta-sep", null, "·"),
            h("span.muted", null, dot(dotState(x), stateLabel(x)), " ", since(x)),
          ),
          x.ports.length
            ? h(
                "div.ports.hero-ports",
                null,
                x.ports.map((p) =>
                  running
                    ? h(
                        "button.desk-btn.desk-btn-quiet.port",
                        { type: "button", onClick: () => app.act.browse(portUrl(p)) },
                        `${p.host} → ${p.container}/${p.proto}`,
                        icon("external", 11),
                      )
                    : h("span.port.off", null, `${p.host} → ${p.container}/${p.proto}`),
                ),
              )
            : null,
        ),
      ),
    );
    const wrong = problemOf(x);
    problem.hidden = !wrong;
    problem.className = `problem ${wrong?.level ?? ""}`;
    if (wrong)
      problem.replaceChildren(
        icon("alert", 18),
        h(
          "div.problem-text",
          null,
          h("b", null, wrong.text),
          h(
            "small",
            null,
            x.state === "exited"
              ? t("container.stoppedWhy", { when: ago(x.finishedAt) })
              : t("container.unhealthy"),
          ),
        ),
        button({
          label: t("dash.diagnose"),
          icon: "sparkle",
          kind: "desk-btn-primary",
          onClick: () => app.ai.diagnose(x.id),
        }),
        button({
          label: t("common.logs"),
          icon: "logs",
          kind: "desk-btn-quiet",
          onClick: () => show("logs"),
        }),
      );
  };

  const make = (/** @type {string} */ id) => {
    if (!c) return null;
    if (id === "logs")
      return createLogView(
        app,
        { kind: "container", id: c.id },
        { name: c.name, running: c.state === "running" },
      );
    if (id === "stats") return createStatsView(app, c);
    if (id === "files") return createFilesView(app, containerSource(c));
    if (id === "exec") return createExecView(app, c);
    if (id === "top") return createTopView(app, c);
    if (id === "details") return createDetailsView(app, c);
    return createInspectView(app, c.raw, c.name);
  };

  const show = (/** @type {string} */ id, /** @type {any} */ reuse = null) => {
    tab = id;
    prefs.tab = id;
    app.savePrefs("container", prefs);
    for (const b of tabs.querySelectorAll("button"))
      b.setAttribute("aria-selected", String(/** @type {HTMLElement} */ (b).dataset.tab === id));
    view?.dispose();
    view = reuse ?? make(id);
    host.replaceChildren(...(view ? [view.element] : []));
  };

  tabs.append(
    ...TABS.map(([id, message, name]) =>
      h(
        "button.desk-tab",
        { type: "button", role: "tab", dataset: { tab: id }, onClick: () => show(id) },
        icon(name, 14),
        t(message),
      ),
    ),
  );
  drawHero();
  show(tab, kept?.view);

  return {
    element,
    get title() {
      return c?.name ?? t("container.label");
    },
    get subtitle() {
      return c ? `${c.image} · ${short(c.id)}` : "";
    },
    stats: true,
    /** The tab that holds a session, taken to the page that replaces this one. */
    takeView() {
      if (!view?.keep) return null;
      const taken = { tab, view };
      view = null;
      return taken;
    },
    /** @param {any} _state @param {Set<string>} changed */
    update(_state, changed) {
      if (!changed.has("containers")) return;
      c = find();
      drawHero();
      if ((c?.state ?? "") !== shownState) {
        shownState = c?.state ?? "";
        if (["logs", "files", "exec", "top", "details", "inspect"].includes(tab)) show(tab);
      }
    },
    /** @param {KeyboardEvent} e */
    key(e) {
      if (/^(INPUT|TEXTAREA)$/.test(/** @type {HTMLElement} */ (e.target)?.tagName ?? ""))
        return false;
      const at = TABS.findIndex(([id]) => id === tab);
      if (e.key === "]" || e.key === "[") {
        const next = TABS[(at + (e.key === "]" ? 1 : TABS.length - 1)) % TABS.length];
        if (next) show(next[0]);
        return true;
      }
      return false;
    },
    dispose: () => view?.dispose(),
  };
}
