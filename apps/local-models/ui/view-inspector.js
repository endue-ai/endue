// The inspector beside the chat (Mod+.): the chat's preset, system prompt, sampling, context,
// reasoning, output format and stop strings. Changes apply to the next answer of the open chat;
// "Use for new chats" keeps them as the defaults.
import { showFieldError } from "@endue-ai/ui";
import { chips, section, segmented, toggle } from "./controls.js";
import { fill, h, icon, iconButton, relabel } from "./dom.js";
import { formatContext, modelKey } from "./models.js";
import { clean, estimateTokens, matches, presetName, presetNote, settingsOf } from "./presets.js";
import { samplingSection } from "./sampling.js";
import { number, said, t } from "./say.js";

/**
 * @typedef {import("./app.js").App} App
 * @typedef {import("./threads.js").Thread} Thread
 */

const CONTEXTS = [2048, 4096, 8192, 16384, 32768, 65536, 131072];

/** @param {App} app */
export function inspectorView(app) {
  const { S } = app;
  const body = h("div.lm-insp-body");
  const heading = h("h2.lm-insp-title");
  const hide = iconButton("x", "", () => {
    S.set({ inspector: false });
    app.savePrefs();
  });
  const el = h(
    "aside.lm-insp",
    null,
    h("header.lm-insp-head", null, icon("sliders"), heading, h("div.lm-head-spacer"), hide),
    body,
  );

  /** The open chat, made when there is none so settings can be set before the first message. */
  const thread = () => S.get().thread ?? app.newChat();

  /** Change the chat's settings and save it. @param {(chat: Thread) => void} change */
  function edit(change, redraw = false) {
    const chat = thread();
    change(chat);
    if (!matches({ system: chat.system, params: chat.params }, app.presets.get(chat.preset)))
      chat.preset = undefined;
    if (Object.keys(chat.nodes).length) app.persist(chat);
    if (redraw) draw();
    else drawHead();
    S.signal("settings", chat);
  }

  /** @param {keyof import("./chat-types.js").Sampling} key @param {unknown} value */
  const setParam = (key, value) =>
    edit((chat) => {
      chat.params = clean({ ...chat.params, [key]: value });
    });

  const presetSelect = /** @type {HTMLSelectElement} */ (
    h("select.desk-field.lm-preset", { "aria-label": t("inspector.preset") })
  );
  presetSelect.addEventListener("change", () => {
    const preset = app.presets.get(presetSelect.value);
    if (!preset) return;
    edit((chat) => Object.assign(chat, settingsOf(preset)), true);
  });

  function drawHead() {
    presetSelect.setAttribute("aria-label", t("inspector.preset"));
    const chat = S.get().thread;
    const current = chat?.preset;
    fill(
      presetSelect,
      h(
        "option",
        { value: "", disabled: true, selected: !current },
        current ? "" : t("inspector.custom"),
      ),
      app.presets
        .all()
        .map((p) =>
          h(
            "option",
            { value: p.id, selected: p.id === current },
            p.builtIn ? presetName(p) : t("inspector.yours", { name: p.name }),
          ),
        ),
    );
  }

  async function savePreset() {
    const chat = S.get().thread;
    if (!chat) return;
    const name = nameField.value.trim();
    if (!name) {
      nameField.focus();
      return;
    }
    const preset = await app.presets.save(name, {
      system: chat.system,
      params: chat.params,
      think: chat.think,
    });
    chat.preset = preset.id;
    nameField.value = "";
    app.toast(t("inspector.saved", { name: preset.name }), "success");
    draw();
  }
  const nameField = /** @type {HTMLInputElement} */ (
    h("input.desk-field", {
      placeholder: t("inspector.nameNew"),
      "aria-label": t("inspector.presetName"),
    })
  );
  nameField.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void savePreset();
  });

  function draw() {
    const chat = S.get().thread;
    const p = chat?.params ?? {};
    const key = chat?.model ?? S.get().selected;
    const model = S.get().models.find((m) => modelKey(m) === key);
    const server = S.get().servers.find((s) => key?.startsWith(`${s.id}|`));
    const reasons = model?.caps.includes("reasoning");
    const max = model?.ctx ?? 131072;
    const system = /** @type {HTMLTextAreaElement} */ (
      h("textarea.desk-field.lm-system", {
        rows: 5,
        placeholder: t("inspector.systemPlaceholder"),
        "aria-label": t("inspector.system"),
      })
    );
    system.value = chat?.system ?? "";
    const sysCount = h(
      "span.lm-ctl-value",
      null,
      t("inspector.approx", { value: number(estimateTokens(system.value)) }),
    );
    system.addEventListener("input", () =>
      fill(sysCount, t("inspector.approx", { value: number(estimateTokens(system.value)) })),
    );
    system.addEventListener("change", () =>
      edit((x) => {
        x.system = system.value;
      }),
    );
    const formatMode = !chat?.format ? "text" : chat.format === "json" ? "json" : "schema";
    const schema = /** @type {HTMLTextAreaElement} */ (
      h("textarea.desk-field.lm-schema", {
        rows: 6,
        spellcheck: "false",
        "aria-label": t("inspector.schema"),
        placeholder: '{ "type": "object", "properties": { … } }',
      })
    );
    schema.value = typeof chat?.format === "object" ? JSON.stringify(chat.format, null, 2) : "";
    const schemaNote = h("p.desk-field-error", { id: "lm-schema-error", role: "alert" });
    schema.addEventListener("change", () => {
      try {
        const parsed = JSON.parse(schema.value);
        showFieldError(schema, schemaNote);
        edit((x) => {
          x.format = parsed;
        });
      } catch (e) {
        showFieldError(schema, schemaNote, t("inspector.notJson", { why: said(e) }));
      }
    });
    fill(
      body,
      section(t("inspector.preset"), "bolt", [
        h(
          "div.lm-ctl",
          null,
          presetSelect,
          h(
            "div.lm-ctl-hint",
            null,
            presetNote(app.presets.get(chat?.preset)) ?? t("inspector.noPreset"),
          ),
        ),
        h(
          "div.lm-ctl-row.lm-save-preset",
          null,
          nameField,
          h(
            "button.desk-btn",
            { type: "button", onClick: () => void savePreset() },
            t("action.save"),
          ),
        ),
      ]),
      section(t("inspector.system"), "chat", [
        h(
          "div.lm-ctl",
          null,
          system,
          h(
            "div.lm-ctl-row",
            null,
            h("span.lm-ctl-hint", null, t("inspector.systemHint")),
            sysCount,
          ),
        ),
      ]),
      samplingSection(p, setParam),
      section(t("inspector.context"), "book", [
        server?.kind === "ollama"
          ? h(
              "div.lm-ctl",
              null,
              h(
                "div.lm-ctl-row",
                null,
                h("label.lm-ctl-label", null, t("ctl.contextLength")),
                h(
                  "span.lm-ctl-value",
                  null,
                  p.contextLength ? formatContext(p.contextLength) : t("ctl.default"),
                ),
              ),
              segmented({
                label: t("ctl.contextLength"),
                value: String(p.contextLength ?? ""),
                options: [
                  { value: "", label: t("inspector.auto") },
                  ...CONTEXTS.filter((c) => c <= max).map((c) => ({
                    value: String(c),
                    label: formatContext(c),
                  })),
                ],
                onChange: (v) =>
                  edit((x) => {
                    x.params = clean({ ...x.params, contextLength: v ? Number(v) : undefined });
                  }, true),
              }),
              h(
                "div.lm-ctl-hint",
                null,
                model?.ctx
                  ? t("inspector.trained", { value: formatContext(model.ctx) })
                  : t("inspector.longer"),
              ),
            )
          : h(
              "div.lm-ctl-hint",
              null,
              server?.ctx
                ? t("inspector.serverSetsCtx", { value: formatContext(server.ctx) })
                : t("inspector.serverSets"),
            ),
      ]),
      reasons
        ? section(t("cap.reasoning"), "lightbulb", [
            toggle({
              label: t("inspector.think"),
              hint: t("inspector.thinkHint"),
              checked: chat?.think !== false,
              onChange: (v) =>
                edit((x) => {
                  x.think = v;
                }),
            }),
          ])
        : null,
      section(t("inspector.output"), "code", [
        segmented({
          label: t("inspector.output"),
          value: formatMode,
          options: [
            { value: "text", label: t("inspector.text") },
            { value: "json", label: "JSON" },
            { value: "schema", label: t("inspector.schema") },
          ],
          onChange: (v) =>
            edit((x) => {
              x.format =
                v === "text"
                  ? undefined
                  : v === "json"
                    ? "json"
                    : {
                        type: "object",
                        properties: { answer: { type: "string" } },
                        required: ["answer"],
                      };
            }, true),
        }),
        formatMode === "schema" ? h("div.lm-ctl", null, schema, schemaNote) : null,
        h(
          "div.lm-ctl-hint",
          null,
          formatMode === "text" ? t("inspector.textHint") : t("inspector.jsonHint"),
        ),
      ]),
      section(
        t("inspector.stop"),
        "stop",
        [
          chips({
            label: t("inspector.stopAt"),
            hint: t("inspector.stopHint"),
            values: p.stop ?? [],
            onChange: (v) => setParam("stop", v),
          }),
        ],
        { open: Boolean(p.stop?.length) },
      ),
      h(
        "div.lm-insp-foot",
        null,
        h(
          "button.desk-btn.desk-btn-quiet",
          { type: "button", onClick: () => void app.saveDefaults(thread()) },
          icon("check"),
          t("inspector.useForNew"),
        ),
        h(
          "button.desk-btn.desk-btn-quiet",
          {
            type: "button",
            onClick: () =>
              edit(
                (x) =>
                  Object.assign(x, {
                    system: "",
                    params: {},
                    preset: "balanced",
                    format: undefined,
                    think: undefined,
                  }),
                true,
              ),
          },
          icon("refresh"),
          t("inspector.reset"),
        ),
      ),
    );
    drawHead();
  }

  /** @type {string | undefined} */
  let drawnFor;
  const words = () => {
    el.setAttribute("aria-label", t("inspector.title"));
    heading.textContent = t("inspector.title");
    relabel(hide, t("inspector.hide"));
  };
  words();
  S.on(["language"], words);
  S.on(["thread", "models", "selected"], (s, changed) => {
    if (!s.inspector) return;
    // A thread touched by its answer keeps the fields as they are; another thread redraws them.
    if (
      !changed.has("language") &&
      changed.has("thread") &&
      s.thread?.id === drawnFor &&
      !changed.has("models") &&
      !changed.has("selected")
    )
      return;
    drawnFor = s.thread?.id;
    draw();
  });
  S.on(["inspector"], (s) => {
    el.hidden = !s.inspector;
    if (s.inspector) draw();
  });
  el.hidden = !S.get().inspector;
  if (S.get().inspector) draw();
  return { el, draw };
}
