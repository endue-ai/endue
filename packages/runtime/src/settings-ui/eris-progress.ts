/**
 * Settings › Eris voice › Progress (ADR 0670): whether she says how far along she is aloud, how
 * often at most, and whether her card and HUD show the percentage; and whether she checks a task
 * before she says it is done (ADR 0671). The keys are the desk's own (`eris/progress-settings.ts`,
 * `eris/check.ts`); only the person changes them.
 */

import { CHECK_SETTING, checksOn } from "../eris/check";
import {
  EVERY_CHOICES,
  PROGRESS_EVERY,
  PROGRESS_PERCENT,
  PROGRESS_VOICE,
  progressEvery,
  progressPercent,
  progressVoice,
} from "../eris/progress-settings";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";

/** The group, and what stops it following changes made elsewhere. */
export function mountProgressSettings(
  settings: Pick<Settings, "get" | "set" | "onChange">,
  language: SettingsLanguage,
): { el: HTMLElement; dispose(): void } {
  const tr = (key: SettingsCopy, n?: number) =>
    settingsText(language, key).replace("{n}", String(n ?? ""));
  const row = (key: string, title: SettingsCopy, hint: SettingsCopy, control: HTMLElement) =>
    h(
      "div",
      { class: "settings-row", "data-setting": key },
      h("div", { class: "settings-row-label" }, h("span", {}, tr(title)), h("p", {}, tr(hint))),
      control,
    );
  const toggle = (key: string, dataKey: string, label: SettingsCopy) => {
    const el = h("input", {
      type: "checkbox",
      class: "desk-check",
      role: "switch",
      "aria-label": tr(label),
      "data-key": dataKey,
      onChange: () => settings.set(key, el.checked),
    });
    return el;
  };
  const voice = toggle(PROGRESS_VOICE, "eris-progress-voice", "erisProgressVoice");
  const percent = toggle(PROGRESS_PERCENT, "eris-progress-percent", "erisProgressPercent");
  const check = toggle(CHECK_SETTING, "eris-check", "erisCheck");
  const every = h(
    "select",
    {
      class: "input desk-select",
      "aria-label": tr("erisProgressEvery"),
      "data-key": "eris-progress-every",
      onChange: () => settings.set(PROGRESS_EVERY, Number(every.value)),
    },
    EVERY_CHOICES.map((n) => h("option", { value: String(n) }, tr("erisSeconds", n))),
  );
  const show = () => {
    voice.checked = progressVoice(settings);
    percent.checked = progressPercent(settings);
    check.checked = checksOn(settings);
    const n = progressEvery(settings);
    // A value set elsewhere that the list does not offer still shows as itself.
    if (!EVERY_CHOICES.some((c) => c === n))
      every.append(h("option", { value: String(n) }, tr("erisSeconds", n)));
    every.value = String(n);
  };
  show();
  const off = settings.onChange((keys) => {
    if (keys.some((key) => key.startsWith("desk.eris.progress.") || key === CHECK_SETTING)) show();
  });
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-progress" },
    h("h3", {}, tr("erisProgress")),
    h(
      "div",
      { class: "settings-group-rows" },
      row(PROGRESS_VOICE, "erisProgressVoice", "erisProgressVoiceHint", voice),
      row(PROGRESS_EVERY, "erisProgressEvery", "erisProgressEveryHint", every),
      row(PROGRESS_PERCENT, "erisProgressPercent", "erisProgressPercentHint", percent),
      row(CHECK_SETTING, "erisCheck", "erisCheckHint", check),
    ),
  );
  return { el, dispose: off };
}
