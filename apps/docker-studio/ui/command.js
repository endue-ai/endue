// A command as a terminal takes it, in the kit's code box: its name over it, and what can be done with
// it at the end.

import { button, h } from "./dom.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App */

/** Copies the command `line` holds at that moment. @param {App} app @param {HTMLElement} line */
export const copyCommand = (app, line) =>
  button({
    label: t("run.copyCommand"),
    icon: "copy",
    kind: "is-xs",
    hideLabel: true,
    onClick: () => void app.act.copy(line.textContent ?? "", t("run.theCommand")),
  });

/** @param {string} name @param {HTMLElement} line Holds the command. @param {Node[]} tools */
export const commandBox = (name, line, ...tools) =>
  h(
    "figure.desk-code.is-wrap",
    null,
    h("figcaption.desk-code-head", null, h("span.desk-code-name", null, name), ...tools),
    h("pre", null, line),
  );
