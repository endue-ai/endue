/**
 * Settings › Eris voice › Work islands: whether the windows her work opens gather in an island
 * beside the person's own (ADR 0800), and how she closes the ones her work is done with: after
 * asking, saying so, or quietly (ADR 0802). The keys are the desk's own (`islands/settings.ts`);
 * only the person changes them, and a change is in force for the next window her work opens or
 * is done with.
 */

import {
  CLOSINGS,
  type Closing,
  closingOf,
  ISLANDS_CLOSING,
  ISLANDS_ON,
  islandsOn,
  touchesClosing,
} from "../islands/settings";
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
  const NAMES: Record<Closing, SettingsCopy> = {
    ask: "erisIslandsClosingAsk",
    tell: "erisIslandsClosingTell",
    quiet: "erisIslandsClosingQuiet",
  };
  const closing = h(
    "select",
    {
      class: "input",
      "aria-label": tr("erisIslandsClosing"),
      "data-key": "eris-islands-closing",
      onChange: () => settings.set(ISLANDS_CLOSING, closing.value),
    },
    CLOSINGS.map((c) => h("option", { value: c }, tr(NAMES[c]))),
  );
  const show = () => {
    on.checked = islandsOn(settings);
    closing.value = closingOf(settings);
    // With no islands she has no window of her work to close.
    closing.disabled = !on.checked;
  };
  show();
  const off = settings.onChange((keys) => {
    if (touchesClosing(keys)) show();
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
      h(
        "div",
        { class: "settings-row", "data-setting": ISLANDS_CLOSING },
        h(
          "div",
          { class: "settings-row-label" },
          h("span", {}, tr("erisIslandsClosing")),
          h("p", {}, tr("erisIslandsClosingHint")),
        ),
        closing,
      ),
    ),
  );
  return { el, dispose: off };
}
