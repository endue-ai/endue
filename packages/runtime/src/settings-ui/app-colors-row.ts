/**
 * Settings › Appearance's row for the colour an app's icon stands on (ADR 0944): on, the colour of
 * its kind of work; off, one plain tile for every app. A mark of each colour shows what it does. It
 * sets `desk.theme.app-colors`, which the theme follows (policies/theme.ts).
 */
import { appFace, appMark, type IconName } from "@endue-ai/ui";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import { type SettingsLanguage, settingsText } from "./copy";
import { toggle } from "./toggle";

export const APP_COLORS = "desk.theme.app-colors";

/** One icon of each kind of work, as a sample: the same whichever apps are installed. */
const SAMPLE: IconName[] = [
  "terminal",
  "mail",
  "globe",
  "calendar",
  "note",
  "image",
  "book",
  "brain",
];

export function appColorsRow(settings: Settings, language: SettingsLanguage): HTMLElement {
  const on = settings.get<boolean>(APP_COLORS, true);
  const label = settingsText(language, "appColors");
  return h(
    "div",
    { class: "settings-row" },
    h(
      "div",
      { class: "settings-row-label" },
      h("span", {}, label),
      h("p", {}, settingsText(language, "appColorsHint")),
      h(
        "div",
        { class: "settings-app-marks", "aria-hidden": "true" },
        SAMPLE.map((icon) => appMark(appFace({ id: icon, icon }), "sm")),
      ),
    ),
    toggle(APP_COLORS, label, on, (next) => settings.set(APP_COLORS, next)),
  );
}
