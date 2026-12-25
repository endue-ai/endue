// The model picker (Mod+L): the kit's finder as a dialog. It holds every chat model under the server it
// is on, then the model files on this computer that the built-in engine can load, filtered as the
// person types, each with what it is (size, quantization, context) and what it can do. The arrow keys
// and Enter choose, as a press does.
import { fill, h, icon } from "./dom.js";
import { formatBytes, formatContext, modelKey, prettyName, splitKey } from "./models.js";
import { t, weave } from "./say.js";

/**
 * @typedef {import("./app.js").App} App
 * @typedef {import("./models.js").Model} Model
 * @typedef {{ name: string, id: string, state: "loaded" | "ready", caps: (HTMLElement | null)[],
 *   facts: (string | undefined)[], current?: boolean, choose: () => void }} Row
 */

/** A name for a model key whose model is not listed now. @param {string} key */
export const modelLabel = (key) => prettyName(splitKey(key).id);

/** @type {Record<string, { icon: import("./dom.js").IconName, label: string }>} What a model can do: the label is a catalog id. */
export const CAPS = {
  vision: { icon: "eye", label: "cap.vision" },
  tools: { icon: "wrench", label: "cap.tools" },
  reasoning: { icon: "lightbulb", label: "cap.reasoning" },
  code: { icon: "code", label: "cap.code" },
  embedding: { icon: "link", label: "cap.embedding" },
};

/** Badges for what a model can do. @param {Pick<Model, "caps">} m */
export function capBadges(m) {
  return m.caps
    .filter((c) => CAPS[c])
    .map((c) =>
      h(
        "span.lm-cap",
        { title: t(CAPS[c].label), dataset: { cap: c } },
        icon(CAPS[c].icon, "", 14),
      ),
    );
}

const context = (/** @type {number | undefined} */ size) =>
  size ? t("model.ctx", { value: formatContext(size) }) : "";

/** One model as an option: whether it is in memory, its name over its id, and what is known of it. */
function drawRow(/** @type {Row} */ row, /** @type {number} */ index, /** @type {boolean} */ lit) {
  const { name, id, state, caps, facts, current, choose } = row;
  const title = t(state === "loaded" ? "state.inMemory" : "state.onDisk");
  return h(
    "div.desk-finder-row.lm-picker-row",
    { id: `lm-picker-${index}`, role: "option", "aria-selected": String(lit), onClick: choose },
    h("span.desk-finder-mark", null, h("span.lm-pill-dot", { dataset: { state }, title })),
    h(
      "span.lm-picker-main",
      null,
      h("span.lm-picker-name", null, name),
      h("span.lm-picker-id", null, id),
    ),
    h("span.lm-picker-caps", null, caps),
    h(
      "span.lm-picker-meta",
      null,
      facts.filter(Boolean).map((fact) => h("span", null, fact)),
    ),
    h("span.lm-picker-check", null, current ? icon("check", "", 16) : null),
  );
}

/** @param {App} app */
export function pickerView(app) {
  const { S } = app;
  const input = /** @type {HTMLInputElement} */ (
    h("input", {
      class: "desk-finder-input",
      type: "text",
      role: "combobox",
      "aria-expanded": "true",
      "aria-controls": "lm-picker-list",
      "aria-autocomplete": "list",
      autocomplete: "off",
      spellcheck: "false",
    })
  );
  const list = h("div.desk-finder-list", { id: "lm-picker-list", role: "listbox" });
  const keys = h("span");
  const manage = h("span");
  const close = () => S.set({ picker: false });
  const el = /** @type {HTMLDialogElement} */ (
    h(
      "dialog.desk-finder.lm-picker",
      {
        // The browser closes it on Escape; a press beside it does too.
        onClose: close,
        onMousedown: (/** @type {MouseEvent} */ e) => e.target === el && close(),
      },
      h("div.desk-finder-field", null, icon("search", "", 16), input),
      list,
      h(
        "div.desk-finder-foot",
        null,
        keys,
        h(
          "button.desk-btn.desk-btn-quiet.is-xs.is-end",
          { type: "button", onClick: () => S.set({ picker: false, view: "models" }) },
          icon("cube"),
          manage,
        ),
      ),
    )
  );
  const kbd = (/** @type {string} */ key) => h("kbd.desk-kbd", null, key);
  const words = () => {
    input.placeholder = t("picker.search");
    input.setAttribute("aria-label", t("picker.search"));
    el.setAttribute("aria-label", t("picker.title"));
    list.setAttribute("aria-label", t("picker.title"));
    fill(keys, weave("picker.keys", {}, { move: kbd("↑↓"), choose: kbd("↵"), close: kbd("Esc") }));
    fill(manage, t("picker.manage"));
  };
  words();
  S.on(["language"], words);

  /** The row that Enter chooses. */
  let lit = 0;
  /** @type {Row[]} */
  let rows = [];

  /** What matches, each server's models and then the files: a heading's words and its rows. */
  function found() {
    const { models, servers, local, selected, thread } = S.get();
    const current = thread?.model ?? selected;
    const q = input.value.trim().toLowerCase();
    const matches = (/** @type {(string | undefined)[]} */ ...words) =>
      !q || words.join(" ").toLowerCase().includes(q);
    const groups = servers.map((server) => ({
      name: server.label,
      head: [
        h("span.lm-server-dot", { dataset: { state: server.status } }),
        server.label,
        server.version ? h("span.lm-muted", null, `· ${server.version}`) : null,
      ],
      rows: models
        .filter((m) => m.serverId === server.id && !m.caps.includes("embedding"))
        .filter((m) => matches(m.name, m.id, m.family))
        .map((m) => ({
          name: m.name,
          id: m.id,
          state: /** @type {const} */ (m.loaded ? "loaded" : "ready"),
          caps: capBadges(m),
          facts: [m.params, m.quant, formatBytes(m.size), context(m.ctx)],
          current: modelKey(m) === current,
          choose: () => app.choose(modelKey(m)),
        })),
    }));
    const files = local
      .filter((f) => !f.error && !app.local.instanceOf(f.path) && matches(f.name, f.file))
      .map((f) => ({
        name: f.name,
        id: f.file,
        state: /** @type {const} */ ("ready"),
        caps: f.projector ? capBadges({ caps: ["vision"] }) : [],
        facts: [f.info?.sizeLabel, f.info?.quant, formatBytes(f.size), context(f.info?.ctx)],
        choose: () => {
          close();
          void app.local.load(f);
        },
      }));
    const name = t("picker.files");
    return [...groups, { name, head: [icon("cpu"), name], rows: files }].filter(
      (group) => group.rows.length,
    );
  }

  /** Why nothing is listed: nothing matches what was typed, or there is no chat model at all. */
  function none() {
    const { models, local } = S.get();
    const any = local.length > 0 || models.some((m) => !m.caps.includes("embedding"));
    return t(any ? "picker.noMatch" : "picker.none", { query: input.value.trim() });
  }

  function draw() {
    const groups = found();
    rows = groups.flatMap((group) => group.rows);
    lit = Math.max(0, Math.min(lit, rows.length - 1));
    let index = 0;
    fill(
      list,
      rows.length
        ? groups.map((group) =>
            h(
              "div",
              { role: "group", "aria-label": group.name },
              h("div.desk-finder-group", { "aria-hidden": "true" }, group.head),
              group.rows.map((row) => {
                const at = index++;
                return drawRow(row, at, at === lit);
              }),
            ),
          )
        : h("div.desk-finder-none", { role: "option", "aria-disabled": "true" }, none()),
    );
    input.setAttribute("aria-activedescendant", rows.length ? `lm-picker-${lit}` : "");
    list.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }

  input.addEventListener("input", () => {
    lit = 0;
    draw();
  });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      lit = (lit + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % Math.max(1, rows.length);
      draw();
    } else if (e.key === "Enter") {
      e.preventDefault();
      rows[lit]?.choose();
    }
  });

  S.on(["picker", "models", "servers", "local"], (s) => {
    if (!s.picker) {
      if (el.open) el.close();
      return;
    }
    if (!el.open) {
      input.value = "";
      lit = 0;
      draw();
      // It opens on the model that is in use.
      lit = rows.findIndex((row) => row.current);
      el.showModal();
      input.focus();
    }
    draw();
  });
  return { el };
}
