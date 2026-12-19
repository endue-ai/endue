/**
 * The settings window's icons: its sections and controls, from the desk's set (`@endue-ai/ui`,
 * endue.ai/design), on the 24 grid with the set's stroke and the text's colour (LK-11).
 */
import { icon } from "../shell/icons";

/** Each section's or control's icon of the set. */
export const SETTINGS_ICONS: Record<string, string> = {
  account: "user",
  general: "settings",
  appearance: "contrast",
  brain: "brain",
  keyboard: "keyboard",
  voice: "mic",
  phone: "phone",
  hands: "hand",
  notifications: "bell",
  accessibility: "accessibility",
  connections: "plug",
  market: "bag",
  apps: "puzzle",
  search: "search",
  close: "close",
  chevron: "chevron-right",
};

/** A section's or control's icon, `size` across: 16 in a row, as a menu's. */
export function settingsIcon(name: string, size = 16): SVGSVGElement {
  return icon(SETTINGS_ICONS[name] ?? "settings", size);
}
