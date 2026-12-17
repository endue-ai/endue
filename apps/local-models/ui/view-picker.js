// The model picker (Mod+L): every chat model of every server, grouped by server, filtered as the
// person types, with what each is (size, quantization, context) and what it can do. Arrow keys and
// Enter choose.
import { fill, h, icon } from "./dom.js";
import { formatBytes, formatContext, modelKey, prettyName, splitKey } from "./models.js";
import { t, weave } from "./say.js";

/**
 * @typedef {import("./app.js").App} App
 * @typedef {import("./models.js").Model} Model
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

/** Badges for what a model can do. @param {Model} m */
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

/** @param {App} app */
export function pickerView(app) {
  const { S } = app;
  const input = /** @type {HTMLInputElement} */ (
    h("input.desk-field.lm-picker-input", {
      type: "search",
    })
  );
  const list = h("div.lm-picker-list", { role: "listbox" });
  const keys = h("span");
  const manage = h("span");
  const panel = h(
    "div.desk-dialog.lm-picker",
    { role: "dialog" },
    h("div.lm-picker-head", null, icon("search"), input, h("kbd.desk-kbd", null, "Esc")),
    list,
    h(
      "div.lm-picker-foot",
      null,
      keys,
      h(
        "button.desk-btn.desk-btn-quiet",
        {
          type: "button",
          onClick: () => {
            S.set({ picker: false, view: "models" });
          },
        },
        icon("cube"),
        manage,
      ),
    ),
  );
  const words = () => {
    input.placeholder = t("picker.search");
    input.setAttribute("aria-label", t("picker.search"));
    panel.setAttribute("aria-label", t("picker.title"));
    fill(
      keys,
      weave(
        "picker.keys",
        {},
        { move: h("kbd.desk-kbd", null, "↑↓"), choose: h("kbd.desk-kbd", null, "Enter") },
      ),
    );
    fill(manage, t("picker.manage"));
  };
  words();
  S.on(["language"], words);
  const el = h(
    "div.lm-scrim",
    {
      hidden: true,
      onMousedown: (/** @type {MouseEvent} */ e) => e.target === el && S.set({ picker: false }),
    },
    panel,
  );
  let active = 0;
  /** @type {Model[]} */
  let rows = [];

  function draw() {
    const { models, servers, selected, thread } = S.get();
    const current = thread?.model ?? selected;
    const q = input.value.trim().toLowerCase();
    const chat = models.filter((m) => !m.caps.includes("embedding"));
    rows = chat.filter(
      (m) => !q || `${m.name} ${m.id} ${m.family ?? ""}`.toLowerCase().includes(q),
    );
    active = Math.max(0, Math.min(active, rows.length - 1));
    if (!rows.length && !S.get().local.length) {
      fill(
        list,
        h(
          "div.lm-picker-empty",
          null,
          chat.length ? t("picker.noMatch", { query: input.value.trim() }) : t("picker.none"),
        ),
      );
      return;
    }
    /** @type {HTMLElement[]} */
    const out = [];
    for (const server of servers) {
      const mine = rows.filter((m) => m.serverId === server.id);
      if (!mine.length) continue;
      out.push(
        h(
          "div.lm-picker-group",
          null,
          h("span.lm-server-dot", { dataset: { state: server.status } }),
          server.label,
          server.version ? h("span.lm-muted", null, ` · ${server.version}`) : null,
        ),
      );
      for (const m of mine) {
        const index = rows.indexOf(m);
        const key = modelKey(m);
        out.push(
          h(
            "button.desk-row.lm-picker-row",
            {
              type: "button",
              role: "option",
              "aria-selected": index === active ? "true" : "false",
              dataset: { current: key === current ? "1" : undefined },
              onMouseenter: (/** @type {MouseEvent} */ e) => {
                active = index;
                for (const r of list.querySelectorAll(".lm-picker-row"))
                  r.setAttribute("aria-selected", r === e.currentTarget ? "true" : "false");
              },
              onClick: () => app.choose(key),
            },
            h("span.lm-pill-dot", {
              dataset: { state: m.loaded ? "loaded" : "ready" },
              title: m.loaded ? t("state.inMemory") : t("state.onDisk"),
            }),
            h(
              "span.lm-picker-main",
              null,
              h("span.lm-picker-name", null, m.name),
              h("span.lm-picker-id", null, m.id),
            ),
            h("span.lm-picker-caps", null, capBadges(m)),
            h(
              "span.lm-picker-meta",
              null,
              [
                m.params,
                m.quant,
                formatBytes(m.size),
                m.ctx ? t("model.ctx", { value: formatContext(m.ctx) }) : "",
              ]
                .filter(Boolean)
                .map((text) => h("span", null, text)),
            ),
            key === current ? icon("check", "lm-picker-check") : h("span.lm-picker-check"),
          ),
        );
      }
    }
    const files = S.get().local.filter(
      (f) =>
        !f.error &&
        !app.local.instanceOf(f.path) &&
        (!q || `${f.name} ${f.file}`.toLowerCase().includes(q)),
    );
    if (files.length) {
      out.push(h("div.lm-picker-group", null, icon("cpu"), t("picker.files")));
      for (const f of files)
        out.push(
          h(
            "button.desk-row.lm-picker-row.lm-picker-file",
            {
              type: "button",
              role: "option",
              "aria-selected": "false",
              onClick: () => {
                S.set({ picker: false });
                void app.local.load(f);
              },
            },
            h("span.lm-pill-dot", { dataset: { state: "ready" }, title: t("state.onDisk") }),
            h(
              "span.lm-picker-main",
              null,
              h("span.lm-picker-name", null, f.name),
              h("span.lm-picker-id", null, f.file),
            ),
            h(
              "span.lm-picker-caps",
              null,
              f.projector
                ? h(
                    "span.lm-cap",
                    { title: t("cap.vision"), dataset: { cap: "vision" } },
                    icon("eye"),
                  )
                : null,
            ),
            h(
              "span.lm-picker-meta",
              null,
              [
                f.info?.sizeLabel,
                f.info?.quant,
                formatBytes(f.size),
                f.info?.ctx ? t("model.ctx", { value: formatContext(f.info.ctx) }) : "",
              ]
                .filter(Boolean)
                .map((text) => h("span", null, text)),
            ),
            h("span.lm-picker-load", null, icon("play")),
          ),
        );
    }
    fill(list, out);
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }

  input.addEventListener("input", () => {
    active = 0;
    draw();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      S.set({ picker: false });
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % Math.max(1, rows.length);
      draw();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const m = rows[active];
      if (m) app.choose(modelKey(m));
    }
  });

  S.on(["picker", "models", "servers"], (s, changed) => {
    el.hidden = !s.picker;
    if (changed.has("picker") && s.picker) {
      input.value = "";
      const current = s.thread?.model ?? s.selected;
      const chat = s.models.filter((m) => !m.caps.includes("embedding"));
      active = Math.max(
        0,
        chat.findIndex((m) => modelKey(m) === current),
      );
      draw();
      requestAnimationFrame(() => input.focus());
    } else if (s.picker) draw();
  });
  return { el };
}
