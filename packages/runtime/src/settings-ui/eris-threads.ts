/**
 * Settings › Eris voice › Work display (ADR 0767): how strongly her work shows round the windows she
 * uses (rich, calm, off) and whether a thread's latest line shows as a chip. The keys are the
 * desk's own (`eris/threads-settings.ts`); only the person changes them, and a change is in force at
 * once.
 */

import {
  chipsOn,
  INTENSITIES,
  type Intensity,
  intensityOf,
  THREADS_CHIPS,
  THREADS_INTENSITY,
  touchesThreads,
} from "../eris/threads-settings";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";

const NAMES: Record<Intensity, SettingsCopy> = {
  rich: "erisThreadsRich",
  calm: "erisThreadsCalm",
  off: "erisThreadsOff",
};

/** The group, and what stops it following changes made elsewhere. */
export function mountThreadSettings(
  settings: Pick<Settings, "get" | "set" | "onChange">,
  language: SettingsLanguage,
): { el: HTMLElement; dispose(): void } {
  const tr = (key: SettingsCopy) => settingsText(language, key);
  const row = (key: string, title: SettingsCopy, hint: SettingsCopy, control: HTMLElement) =>
    h(
      "div",
      { class: "settings-row", "data-setting": key },
      h("div", { class: "settings-row-label" }, h("span", {}, tr(title)), h("p", {}, tr(hint))),
      control,
    );
  const strength = h(
    "select",
    {
      class: "input",
      "aria-label": tr("erisThreadsIntensity"),
      "data-key": "eris-threads-intensity",
      onChange: () => settings.set(THREADS_INTENSITY, strength.value),
    },
    INTENSITIES.map((i) => h("option", { value: i }, tr(NAMES[i]))),
  );
  const chips = h("input", {
    type: "checkbox",
    class: "desk-check",
    role: "switch",
    "aria-label": tr("erisThreadsChips"),
    "data-key": "eris-threads-chips",
    onChange: () => settings.set(THREADS_CHIPS, chips.checked),
  });
  const show = () => {
    strength.value = intensityOf(settings);
    chips.checked = chipsOn(settings);
    // Chips ride on the threads: with none drawn there is nothing to show them on.
    chips.disabled = strength.value === "off";
  };
  show();
  const off = settings.onChange((keys) => {
    if (touchesThreads(keys)) show();
  });
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-threads" },
    h("h3", {}, tr("erisThreads")),
    h(
      "div",
      { class: "settings-group-rows" },
      row(THREADS_INTENSITY, "erisThreadsIntensity", "erisThreadsIntensityHint", strength),
      row(THREADS_CHIPS, "erisThreadsChips", "erisThreadsChipsHint", chips),
    ),
  );
  return { el, dispose: off };
}
