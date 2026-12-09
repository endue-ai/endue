// Explore images: search the registry (docker search) with a few well-known images to start from;
// each result says whether it is official, how many stars it has and whether it is already here,
// with Pull and Run.

import { button, h, icon, pill } from "./dom.js";
import { errorText } from "./errors.js";
import { count } from "./format.js";
import { searchImages } from "./image-search.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App */

const STARTERS = [
  ["nginx", "hub.about.nginx", "hub"],
  ["postgres", "hub.about.relational", "volume"],
  ["redis", "hub.about.redis", "memory"],
  ["node", "hub.about.node", "terminal"],
  ["python", "hub.about.python", "terminal"],
  ["mysql", "hub.about.relational", "volume"],
  ["mongo", "hub.about.mongo", "volume"],
  ["alpine", "hub.about.alpine", "layers"],
  ["traefik", "hub.about.traefik", "network"],
  ["grafana/grafana", "hub.about.grafana", "chart"],
  ["ollama/ollama", "hub.about.ollama", "sparkle"],
  ["ubuntu", "hub.about.ubuntu", "layers"],
];

/** @param {App} app */
export function createHub(app) {
  const results = h("div.hub-results");
  const status = h("p.muted.hub-status");
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let last = "";
  const here = () =>
    new Set(app.store.state.images.flatMap((i) => i.refs.map((r) => r.split(":")[0])));

  const card = (
    /** @type {string} */ name,
    /** @type {string} */ about,
    /** @type {{ official?: boolean, stars?: number, icon?: import("./dom.js").IconName }} */ o = {},
  ) =>
    h(
      "article.card.hub-card",
      null,
      h(
        "div.hub-top",
        null,
        h("span.result-icon", null, icon(o.icon ?? (o.official ? "shield" : "layers"), 18)),
        h(
          "div.hub-name",
          null,
          h("b", null, name),
          h(
            "span.hub-pills",
            null,
            o.official ? pill(t("hub.official"), "accent") : null,
            here().has(name) || here().has(`docker.io/library/${name}`)
              ? pill(t("hub.here"), "ok")
              : null,
          ),
        ),
        o.stars !== undefined ? h("span.stars", null, icon("star", 13), count(o.stars)) : null,
      ),
      h("p.hub-about", null, about || t("hub.noDescription")),
      h(
        "div.hub-actions",
        null,
        button({
          label: t("common.pull"),
          icon: "download",
          kind: "desk-btn-quiet",
          onClick: () => app.dialogs.pull(name),
        }),
        button({
          label: t("common.run"),
          icon: "play",
          kind: "desk-btn-quiet",
          onClick: () => app.dialogs.run(`${name}:latest`),
        }),
      ),
    );

  const starters = () => {
    status.textContent = t("hub.starters");
    results.replaceChildren(
      ...STARTERS.map(([name, about, ic]) =>
        card(name ?? "", about ? t(about) : "", { icon: /** @type {any} */ (ic) }),
      ),
    );
  };

  const search = async (/** @type {string} */ term) => {
    last = term;
    if (term.trim().length < 2) return starters();
    status.replaceChildren(h("span.spinner"), ` ${t("hub.searching")}`);
    try {
      const rows = await searchImages(app.docker, term);
      if (term !== last) return;
      status.textContent = t("hub.found", { count: rows.length, term: term.trim() });
      results.replaceChildren(
        ...rows.map(({ name, description, official, stars }) =>
          card(name, description, { official, stars }),
        ),
      );
    } catch (error) {
      if (term !== last) return;
      status.textContent = errorText(error);
      results.replaceChildren();
    }
  };

  const box = /** @type {HTMLInputElement} */ (
    h("input.desk-field.hub-search", {
      type: "search",
      placeholder: t("hub.placeholder"),
      "aria-label": t("hub.searchLabel"),
      onInput: () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void search(box.value), 350);
      },
    })
  );
  const element = h(
    "div.page.hub",
    null,
    h(
      "section.hub-hero",
      null,
      h("h2", null, t("hub.heading")),
      h("p.muted", null, t("hub.hint")),
      h("label.search-wrap.wide.big", null, icon("search", 18), box),
    ),
    status,
    results,
  );
  starters();
  queueMicrotask(() => box.focus());
  return {
    element,
    title: t("hub.title"),
    subtitle: "Docker Hub",
    tools: () => [
      button({
        label: t("hub.pullByName"),
        icon: "download",
        kind: "desk-btn-primary",
        onClick: () => app.dialogs.pull(),
      }),
    ],
    /** @param {any} _s @param {Set<string>} changed */
    update(_s, changed) {
      if (changed.has("images") && !last) starters();
    },
    search: (/** @type {string} */ text) => {
      box.value = text;
      void search(text);
    },
  };
}
