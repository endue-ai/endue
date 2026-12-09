// Build an image: the context folder, the Dockerfile (the folder's own when empty), a tag, a stage,
// platforms, build arguments, --no-cache and --pull, and the command line it makes; the build then
// runs on the Builds page, its steps shown as they go.

import { buildArgs, buildForm } from "./build.js";
import { button, h, icon } from "./dom.js";
import { errorText } from "./errors.js";
import { check, field, input, rows, select } from "./form.js";
import { shellLine } from "./images.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App */

/** @param {App} app @param {Partial<import("./build.js").BuildForm>} [preset] */
export function openBuildDialog(app, preset = {}) {
  const form = { ...buildForm(), ...preset };
  const line = h("code.cmd-line");
  const problem = h("p.form-error", { role: "alert" });
  const go = button({
    label: t("build.go"),
    icon: "build",
    kind: "desk-btn-primary",
    onClick: () => {
      try {
        buildArgs(form);
      } catch {
        return;
      }
      dialog.close();
      app.go("builds");
      void app.builds
        .start(form)
        .catch((/** @type {any} */ e) => app.toast(errorText(e), "danger"));
    },
  });
  const changed = () => {
    try {
      line.textContent = shellLine(buildArgs(form));
      problem.textContent = "";
      go.disabled = false;
    } catch (error) {
      line.textContent = "";
      problem.textContent = form.context ? errorText(error) : "";
      go.disabled = true;
    }
  };
  const text = (
    /** @type {keyof typeof form} */ key,
    /** @type {string} */ placeholder,
    mono = true,
  ) =>
    input({
      value: String(form[key] ?? ""),
      placeholder,
      mono,
      label: String(key),
      onInput: (v) => {
        /** @type {any} */ (form)[key] = v;
        changed();
      },
    });
  const dialog = app.overlay.dialog({
    title: t("builds.buildImage"),
    subtitle: t("build.subtitle"),
    icon: "build",
    wide: true,
    body: h(
      "div.run-form",
      null,
      h(
        "div.form-grid",
        null,
        field(
          t("build.context"),
          text("context", "/Users/you/code/app"),
          t("build.contextHint"),
          "span2",
        ),
        field("Dockerfile", text("dockerfile", t("build.dockerfilePlaceholder"))),
        field(t("common.tag"), text("tag", "app:dev")),
        field(t("build.stage"), text("target", t("build.stagePlaceholder")), t("build.stageHint")),
        field(
          t("build.platform"),
          select(
            [
              ["", t("build.thisEngine")],
              ["linux/amd64", "linux/amd64"],
              ["linux/arm64", "linux/arm64"],
              ["linux/amd64,linux/arm64", t("build.both")],
            ],
            form.platform,
            (v) => {
              form.platform = v;
              changed();
            },
            t("build.platform"),
          ),
        ),
      ),
      rows({
        title: t("build.args"),
        items: form.args,
        make: () => ({ key: "", value: "" }),
        add: t("build.addArg"),
        changed,
        row: (a, ch) => [
          input({
            value: a.key,
            placeholder: "NAME",
            mono: true,
            label: t("common.name"),
            onInput: (v) => {
              a.key = v;
              ch();
            },
          }),
          h("span.rows-arrow", null, "="),
          input({
            value: a.value,
            placeholder: t("build.argValuePlaceholder"),
            mono: true,
            label: t("build.value"),
            onInput: (v) => {
              a.value = v;
              ch();
            },
          }),
        ],
      }),
      h(
        "div.checks",
        null,
        check(t("build.noCache"), form.noCache, (on) => {
          form.noCache = on;
          changed();
        }),
        check(t("build.pull"), form.pull, (on) => {
          form.pull = on;
          changed();
        }),
      ),
      h(
        "div.cmd-preview",
        null,
        h("span.field-label", null, t("build.commandLine")),
        h("div.cmd-box", null, icon("terminal", 14), line),
      ),
      problem,
    ),
    actions: [
      button({ label: t("common.cancel"), kind: "desk-btn-quiet", onClick: () => dialog.close() }),
      go,
    ],
  });
  changed();
}
