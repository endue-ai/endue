/**
 * The settings window's icons: its sections and controls, from the desk's set (`@endue-ai/ui`,
 * endue.ai/design), on the 24 grid with the set's stroke and the text's colour (LK-11).
 */
import { icon } from "../shell/icons";

/** Each section's or control's icon of the set. */
export const SETTINGS_ICONS: Record<string, string> = {
  account: "user",
  general: "settings",
  voice: "sparkle",
  appearance: "contrast",
  keyboard: "keyboard",
  apps: "puzzle",
  connections: "plug",
  advanced: "wrench",
  close: "close",
  chevron: "chevron-right",
};

/** A section's or control's icon, `size` across: 16 in a row, as a menu's. */
export function settingsIcon(name: string, size = 16): SVGSVGElement {
  return icon(SETTINGS_ICONS[name] ?? "settings", size);
}
