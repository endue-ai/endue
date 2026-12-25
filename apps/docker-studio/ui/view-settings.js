// Settings: where docker is found, how long a stop waits, how many log lines open and are kept,
// the shell a terminal or the Exec tab starts, and whether removing asks first. Each change is the
// desk's own setting (endue.docker-studio.*), so it holds on every desk the person uses.

import { showStatus } from "@endue-ai/ui";
import { button, h, icon } from "./dom.js";
import { failed } from "./errors.js";
import { field, input, toggle } from "./form.js";
import { KEYS, settle } from "./settings.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App */

/** @param {App} app */
export function createSettings(app) {
  const save = async (/** @type {keyof typeof KEYS} */ key, /** @type {unknown} */ raw) => {
    const value = settle(key, raw);
    /** @type {any} */ (app.settings)[key] = value;
    try {
      await app.ctx.settings?.set?.(KEYS[key], value);
      showStatus(saved, t("settings.saved"));
    } catch (error) {
      showStatus(saved, failed(error, t("settings.notSaved")));
    }
  };
  const saved = h("div.muted.saved", { role: "status" });
  const num = (
    /** @type {keyof typeof KEYS} */ key,
    /** @type {string} */ label,
    /** @type {string} */ hint,
  ) =>
    field(
      label,
      input({
        value: String(app.settings[key]),
        mono: true,
        label,
        onInput: (v) => void save(key, Number(v)),
      }),
      hint,
    );
  const engineLine = h("p.muted");
  const drawEngine = () => {
    const info = app.store.state.engine.info;
    engineLine.replaceChildren(
      icon("info", 13),
      ` ${
        info
          ? t(
              app.store.state.context || info.context
                ? "settings.engine"
                : "settings.engineDefault",
              {
                client: info.client,
                server: info.server,
                api: info.api,
                context: app.store.state.context || info.context || "",
              },
            )
          : t("settings.noEngine")
      }`,
    );
  };
  drawEngine();
  const element = h(
    "div.page.settings",
    null,
    h(
      "article.card",
      null,
      h("header.card-head", null, h("h2", null, t("settings.program")), saved),
      h(
        "div.settings-body",
        null,
        field(
          t("settings.where"),
          input({
            value: app.settings.path,
            mono: true,
            placeholder: t("settings.wherePlaceholder"),
            label: "PATH",
            onInput: (v) => void save("path", v),
          }),
          t("settings.whereHint"),
        ),
        engineLine,
        button({
          label: t("shell.section.contexts"),
          icon: "server",
          kind: "desk-btn-quiet",
          onClick: () => app.go("contexts"),
        }),
      ),
    ),
    h(
      "article.card",
      null,
      h("header.card-head", null, h("h2", null, t("settings.containersLogs"))),
      h(
        "div.settings-body.grid2",
        null,
        num("stopTimeout", t("settings.stopTimeout"), t("settings.stopTimeoutHint")),
        field(
          t("settings.shell"),
          input({
            value: app.settings.shell,
            mono: true,
            label: t("settings.shellLabel"),
            onInput: (v) => void save("shell", v),
          }),
          t("settings.shellHint"),
        ),
        num("logTail", t("settings.logTail"), t("settings.logTailHint")),
        num("logMax", t("settings.logMax"), t("settings.logMaxHint")),
      ),
    ),
    h(
      "article.card",
      null,
      h("header.card-head", null, h("h2", null, t("settings.asking"))),
      h(
        "div.settings-body",
        null,
        toggle(t("settings.confirm"), app.settings.confirm, (on) => void save("confirm", on)),
        h("p.muted", null, t("settings.aiNote")),
      ),
    ),
  );
  return {
    element,
    title: t("shell.settings"),
    subtitle: "Docker Studio",
    /** @param {any} _s @param {Set<string>} changed */
    update(_s, changed) {
      if (changed.has("engine") || changed.has("context")) drawEngine();
    },
  };
}
