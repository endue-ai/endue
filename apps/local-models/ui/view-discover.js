// Discover: search Hugging Face for GGUF models, sorted and narrowed by what they do; a repository
// chosen shows beside the results; Ollama models pull by name; the downloads run below. Nothing is
// asked of the internet until the page opens or the person searches.
import { ago, fill, h, icon } from "./dom.js";
import { details, readme, repoCaps, SORTS, search } from "./hub.js";
import { paramsOf } from "./models.js";
import { said, t } from "./say.js";
import { downloadsView } from "./view-downloads.js";
import { count, errorView, hubModelView, loadingView } from "./view-hub-model.js";
import { CAPS } from "./view-picker.js";

/**
 * @typedef {import("./app.js").App} App
 * @typedef {import("./hub.js").HubRepo} HubRepo
 */

const KINDS = [
  { id: "all", label: "discover.all" },
  { id: "vision", label: "cap.vision" },
  { id: "reasoning", label: "cap.reasoning" },
  { id: "code", label: "cap.code" },
  { id: "embedding", label: "cap.embedding" },
];

/** @param {App} app */
export function discoverView(app) {
  const { S } = app;
  const bridge = app.store.bridge;
  /** @type {HubRepo[]} */
  let results = [];
  let kind = "all";
  /** @type {string | null} */
  let chosen = null;
  let asked = false;
  let busy = false;
  /** @type {string | null} */
  let failure = null;
  let seq = 0;

  const field = /** @type {HTMLInputElement} */ (
    h("input.desk-field.lm-hub-search", {
      type: "search",
    })
  );
  const sort = /** @type {HTMLSelectElement} */ (
    h(
      "select.desk-field.lm-hub-sort",
      null,
      Object.entries(SORTS).map(([v, label]) => h("option", { value: v, dataset: { label } })),
    )
  );
  const kinds = h("div.desk-tabs.lm-seg.lm-hub-kinds", { role: "radiogroup" });
  const list = h("div.lm-hub-list");
  const detail = h("div.lm-hub-detail");
  const pullField = /** @type {HTMLInputElement} */ (
    h("input.desk-field", { placeholder: "llama3.2:3b" })
  );
  const pullRow = h("div.lm-hub-pull");
  const title = h("h1.lm-page-title.desk-header-title");
  const sub = h("p.lm-page-sub.desk-header-desc");
  const el = h(
    "section.lm-page.lm-discover",
    null,
    h("header.lm-page-head.desk-header", null, h("div.desk-header-text", null, title, sub)),
    h(
      "div.lm-hub-bar",
      null,
      h("label.lm-search-wrap.lm-hub-field", null, icon("search"), field),
      sort,
      kinds,
    ),
    h("div.lm-hub-body", null, list, detail),
    pullRow,
    downloadsView(app).el,
  );

  async function run() {
    const mine = ++seq;
    busy = true;
    failure = null;
    draw();
    try {
      const found = await search(bridge, { q: field.value, sort: /** @type {any} */ (sort.value) });
      if (mine !== seq) return;
      results = found;
      if (!chosen && results[0]) void open(results[0].id);
    } catch (e) {
      if (mine !== seq) return;
      failure = said(e);
      results = [];
    }
    busy = false;
    draw();
  }

  /** @param {string} id */
  async function open(id) {
    chosen = id;
    draw();
    fill(detail, loadingView());
    try {
      const [d, card] = await Promise.all([details(bridge, id), readme(bridge, id)]);
      if (chosen !== id) return;
      const paint = () => chosen === id && fill(detail, hubModelView(app, d, card));
      paint();
      const off = S.on(["downloads", "local", "memory", "measurements"], () =>
        chosen === id ? paint() : off(),
      );
    } catch (e) {
      if (chosen === id) errorView(detail, said(e));
    }
  }

  /** @param {HubRepo} r */
  function card(r) {
    const caps = repoCaps(r);
    const [org, name] = r.id.split("/");
    return h(
      "button.desk-row.lm-hub-card-row",
      {
        type: "button",
        "aria-current": chosen === r.id ? "true" : undefined,
        dataset: { active: chosen === r.id ? "1" : undefined },
        onClick: () => void open(r.id),
      },
      h("div.lm-hub-avatar", null, org.slice(0, 1).toUpperCase()),
      h(
        "div.lm-hub-card-main",
        null,
        h("div.lm-hub-card-name", null, name.replace(/[-_.]?gguf$/i, "")),
        h(
          "div.lm-hub-card-meta",
          null,
          h("span", null, org),
          paramsOf(name) ? h("span", null, paramsOf(name)) : null,
          h("span", null, icon("download", "", 12), count(r.downloads)),
          h("span", null, "♥ ", count(r.likes)),
          r.updated ? h("span", null, ago(Date.parse(r.updated))) : null,
        ),
      ),
      h(
        "span.lm-picker-caps",
        null,
        caps.map((c) =>
          h(
            "span.lm-cap",
            { title: t(CAPS[c].label), dataset: { cap: c } },
            icon(CAPS[c].icon, "", 14),
          ),
        ),
      ),
    );
  }

  function draw() {
    fill(
      kinds,
      KINDS.map((k) =>
        h(
          "button.desk-tab",
          {
            type: "button",
            role: "radio",
            "aria-selected": k.id === kind ? "true" : "false",
            "aria-checked": k.id === kind ? "true" : "false",
            onClick: () => {
              kind = k.id;
              draw();
            },
          },
          t(k.label),
        ),
      ),
    );
    const shown =
      kind === "all"
        ? results
        : results.filter((r) => repoCaps(r).includes(/** @type {any} */ (kind)));
    el.dataset.detail = chosen ? "1" : "";
    fill(
      list,
      failure
        ? h(
            "div.desk-error.lm-hub-failed",
            { role: "alert" },
            h("p", null, failure),
            h(
              "button.desk-btn",
              { type: "button", onClick: () => void run() },
              t("discover.again"),
            ),
          )
        : busy && !results.length
          ? h("div.lm-hub-loading", null, h("span.lm-spinner"), t("discover.searching"))
          : shown.length
            ? shown.map(card)
            : h("div.lm-side-empty", null, asked ? t("discover.none") : t("discover.prompt")),
    );
    const ollama = S.get().servers.find((s) => s.kind === "ollama" && s.status === "online");
    pullRow.hidden = !ollama;
    if (ollama)
      fill(
        pullRow,
        icon("server"),
        h(
          "span",
          null,
          h("strong", null, t("discover.pull.title")),
          h("span.lm-muted", null, ` ${t("discover.pull.hint")}`),
        ),
        pullField,
        h(
          "button.desk-btn",
          {
            type: "button",
            onClick: () => {
              const name = pullField.value.trim();
              if (!name) return pullField.focus();
              app.local.downloads.add({ kind: "ollama", name, server: ollama.id, total: 0 });
              pullField.value = "";
            },
          },
          icon("download"),
          t("discover.pull.button"),
        ),
      );
  }

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let typing;
  field.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      asked = true;
      chosen = null;
      void run();
    }, 350);
  });
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      clearTimeout(typing);
      asked = true;
      chosen = null;
      void run();
    }
  });
  const words = () => {
    title.textContent = t("discover.title");
    sub.textContent = t("discover.sub");
    field.placeholder = t("discover.search");
    field.setAttribute("aria-label", t("picker.search"));
    sort.setAttribute("aria-label", t("discover.sort"));
    for (const option of sort.querySelectorAll("option"))
      option.textContent = t(/** @type {HTMLElement} */ (option).dataset.label ?? "");
    pullField.setAttribute("aria-label", t("discover.pull.label"));
  };
  words();
  S.on(["language"], words);
  sort.addEventListener("change", () => void run());
  S.on(["servers"], draw);
  S.on(["view"], (s) => {
    if (s.view === "discover" && !asked) {
      asked = true;
      void run();
    }
  });
  draw();
  if (S.get().view === "discover") {
    asked = true;
    void run();
  }
  return { el };
}
