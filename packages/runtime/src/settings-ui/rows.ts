/**
 * The parts a hand-written panel of Settings is made of: a group under its name, a row (its name and
 * what it does, then its control) and a choice of a setting's values. A row is the kit's
 * `.desk-setting` (form.css) with the window's own measures.
 */
import type { Settings } from "../settings";
import { type Child, h } from "../shell/dom";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";

export interface RowParts {
  group(title: SettingsCopy | null, ...rows: Child[]): HTMLElement;
  row(title: SettingsCopy, hint: SettingsCopy | undefined, control: HTMLElement): HTMLElement;
  /** A choice of `key`'s values; `read` turns the chosen one into the value kept. */
  select(
    key: string,
    title: SettingsCopy,
    choices: [string, SettingsCopy][],
    read?: (value: string) => unknown,
  ): HTMLSelectElement;
}

export function rowParts(
  settings: Pick<Settings, "get" | "set">,
  language: SettingsLanguage,
): RowParts {
  const tr = (key: SettingsCopy) => settingsText(language, key);
  return {
    group: (title, ...rows) =>
      h(
        "section",
        { class: "settings-group" },
        title ? h("h3", {}, tr(title)) : null,
        h("div", { class: "settings-group-rows" }, rows),
      ),
    row: (title, hint, control) =>
      h(
        "div",
        { class: "settings-row desk-setting" },
        h(
          "div",
          { class: "settings-row-label" },
          h("span", {}, tr(title)),
          hint ? h("p", {}, tr(hint)) : null,
        ),
        control,
      ),
    select: (key, title, choices, read = (value) => value) => {
      const el = h(
        "select",
        {
          class: "input desk-select",
          "aria-label": tr(title),
          "data-key": key,
          onChange: () => settings.set(key, read(el.value)),
        },
        choices.map(([value, label]) => h("option", { value }, tr(label))),
      );
      el.value = String(settings.get<unknown>(key));
      return el;
    },
  };
}
