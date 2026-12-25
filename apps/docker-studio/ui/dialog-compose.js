// Compose up a file: the compose.yaml's path, a project name (or Compose's from the folder),
// build and pull switches, and Compose's own lines as it creates and starts each service.

import { showError } from "@endue-ai/ui";
import { commandBox } from "./command.js";
import { upArgs } from "./compose.js";
import { button, h } from "./dom.js";
import { errorText, failed } from "./errors.js";
import { check, field, input } from "./form.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App */

/** @param {App} app */
export function openComposeDialog(app) {
  const o = { file: "", project: "", build: false, pull: false };
  const out = h("pre.desk-code.is-wrap.compose-out", { hidden: true });
  const wrong = h("div.desk-error-panel", { hidden: true });
  const line = h("code");
  const sync = () => {
    try {
      line.textContent = `docker ${upArgs(o).join(" ")}`;
      go.disabled = false;
    } catch (error) {
      line.textContent = errorText(error);
      go.disabled = true;
    }
  };
  const go = button({
    label: t("compose.up"),
    icon: "play",
    kind: "desk-btn-primary",
    onClick: async () => {
      go.disabled = true;
      showError(wrong, null);
      out.hidden = false;
      out.textContent = "";
      const dir = o.file.slice(0, o.file.lastIndexOf("/")) || "/";
      try {
        await app.docker(upArgs(o), {
          cwd: dir,
          timeoutMs: 0,
          onLine: (_stream, text) => {
            out.textContent += `${text}\n`;
            out.scrollTop = out.scrollHeight;
          },
        });
        app.toast(t("compose.isUp"), "success");
        void app.engine.load("projects");
        void app.engine.load("containers");
        dialog.close();
        app.go("compose");
      } catch (error) {
        showError(wrong, failed(error, t("compose.notUp")));
        go.disabled = false;
      }
    },
  });
  const dialog = app.overlay.dialog({
    title: t("compose.upFile"),
    subtitle: t("compose.dialogSubtitle"),
    wide: true,
    body: [
      field(
        t("compose.file"),
        input({
          placeholder: "/Users/you/code/app/compose.yaml",
          mono: true,
          label: t("compose.file"),
          onInput: (v) => {
            o.file = v.trim();
            sync();
          },
        }),
        t("compose.fileHint"),
      ),
      field(
        t("compose.project"),
        input({
          placeholder: t("compose.projectPlaceholder"),
          label: t("compose.project"),
          onInput: (v) => {
            o.project = v;
            sync();
          },
        }),
      ),
      h(
        "div.checks",
        null,
        check(t("compose.build"), false, (on) => {
          o.build = on;
          sync();
        }),
        check(t("compose.pull"), false, (on) => {
          o.pull = on;
          sync();
        }),
      ),
      commandBox(t("build.commandLine"), line),
      out,
      wrong,
    ],
    actions: [button({ label: t("common.close"), onClick: () => dialog.close() }), go],
  });
  sync();
}
