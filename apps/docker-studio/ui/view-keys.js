// The keys, shown with ?: the studio's own single keys (the desk keeps every chord with Mod or
// Alt), those of the lists, and those of a container's page.

import { h } from "./dom.js";
import { SECTIONS } from "./view-shell.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App */

/** The groups of keys: [group id, [key or its message id, what it does as a message id]]. */
const GROUPS = /** @type {Array<[string, Array<[string, string]>]>} */ ([
  [
    "everywhere",
    [
      ["/", "search"],
      ["A", "askAi"],
      ["?", "keys"],
      ["Esc", "back"],
    ],
  ],
  [
    "list",
    [
      ["keys.moveKeys", "move"],
      ["Space", "mark"],
      ["↵", "open"],
      ["Esc", "clear"],
      ["keys.rightClick", "menu"],
    ],
  ],
  ["container", [["[ ]", "tabs"]]],
]);

/** @param {App} app */
export function openKeys(app) {
  app.overlay.dialog({
    title: t("keys.title"),
    icon: "keyboard",
    body: GROUPS.map(([group, keys]) => {
      const rows = keys.map(([k, what]) => [k.startsWith("keys.") ? t(k) : k, t(`keys.${what}`)]);
      if (group === "everywhere")
        rows.push(...SECTIONS.map((s, i) => [String(i + 1), t(`shell.section.${s.id}`)]));
      return h(
        "section.keys-group",
        null,
        h("h3", null, t(`keys.group.${group}`)),
        h(
          "dl.keys-list",
          null,
          rows.flatMap(([k, what]) => [h("dt", null, h("kbd", null, k)), h("dd", null, what)]),
        ),
      );
    }),
  });
}
