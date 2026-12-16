/**
 * A row of Settings that opens another of its sections: the section's icon, the row's words and a
 * chevron. One shape for every such row, so the design system's check counts it once.
 */
import { h } from "../shell/dom";
import { settingsIcon } from "./icons";
import type { SettingsSection } from "./panels";

export function settingsLink(
  target: SettingsSection,
  label: string,
  navigate: (target: SettingsSection) => void,
): HTMLButtonElement {
  return h(
    "button",
    { class: "settings-link", type: "button", onClick: () => navigate(target) },
    h("span", { class: `settings-category-icon ${target}` }, settingsIcon(target)),
    h("span", {}, label),
    settingsIcon("chevron", 14),
  );
}
