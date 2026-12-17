/**
 * Settings › Eris voice › Work islands (ADR 0800): whether the windows her work opens gather in an
 * island beside the person's own. The key is the desk's own (`islands/settings.ts`); only the
 * person changes it, and a change is in force for the next window her work opens.
 */

import { ISLANDS_ON, islandsOn, touchesIslands } from "../islands/settings";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";

/** The group, and what stops it following changes made elsewhere. */
export function mountIslandSettings(
  settings: Pick<Settings, "get" | "set" | "onChange">,
  language: SettingsLanguage,
): { el: HTMLElement; dispose(): void } {
  const tr = (key: SettingsCopy) => settingsText(language, key);
  const on = h("input", {
    type: "checkbox",
    class: "desk-check",
    role: "switch",
    "aria-label": tr("erisIslandsOn"),
    "data-key": "eris-islands-on",
    onChange: () => settings.set(ISLANDS_ON, on.checked),
  });
  const show = () => {
    on.checked = islandsOn(settings);
  };
  show();
  const off = settings.onChange((keys) => {
    if (touchesIslands(keys)) show();
  });
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-islands" },
    h("h3", {}, tr("erisIslands")),
    h(
      "div",
      { class: "settings-group-rows" },
      h(
        "div",
        { class: "settings-row", "data-setting": ISLANDS_ON },
        h(
          "div",
          { class: "settings-row-label" },
          h("span", {}, tr("erisIslandsOn")),
          h("p", {}, tr("erisIslandsOnHint")),
        ),
        on,
      ),
    ),
  );
  return { el, dispose: off };
}
