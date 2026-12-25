/**
 * The hand-written panels of Settings: General (the desk's language, its notifications, its version)
 * and Appearance (light or dark, themes, wallpaper, app icons, the desk's edges, contrast and motion).
 * Where each section is, and how it is found, is `places.ts`.
 */
import type { Settings } from "../settings";
import { append, type Child, h } from "../shell/dom";
import { EDGES } from "../shell/edges";
import { NAMES } from "../shell/names";
import { appColorsRow } from "./app-colors-row";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";
import { rowParts } from "./rows";
import { systemNoticesRow } from "./system-notices-row";
import { toggle } from "./toggle";

export {
  description,
  findPlace,
  findSections,
  placeOf,
  SECTIONS,
  type SettingsPlace,
  type SettingsSection,
  type SettingsTab,
} from "./places";

/** What a panel shows besides its own rows: General's version and language, Appearance's way to the
 * theme studio (in the panel, so it keeps the gap between groups). */
export interface PanelExtras {
  version?: Child;
  general?: Child[];
  appearance?: Child[];
}

export function settingsPanel(
  section: "general" | "appearance",
  settings: Settings,
  language: SettingsLanguage,
  extras: PanelExtras = {},
): HTMLElement {
  const tr = (key: SettingsCopy) => settingsText(language, key);
  const { group, row, select } = rowParts(settings, language);
  const el = h("div", { class: "settings-panel-body" });
  if (section === "general") {
    const dnd = settings.get<boolean>("desk.notify.dnd");
    append(el, [
      extras.general ?? [],
      // This desk's notifications; the endue.ai inbox is the account's (ADR 0130).
      group(
        "behavior",
        row(
          "dnd",
          "dndHint",
          toggle("dnd", tr("dnd"), dnd, (on) => settings.set("desk.notify.dnd", on)),
        ),
        systemNoticesRow(settings, language),
      ),
      h("p", { class: "settings-footnote" }, tr("historyHint")),
      extras.version,
    ]);
    return el;
  }
  const current = settings.get<string>("desk.theme.scheme");
  append(el, [
    // Under the section's own name, so the group says it again only to a screen reader.
    group(
      null,
      h(
        "div",
        { class: "settings-appearances", role: "group", "aria-label": tr("appearance") },
        (["light", "dark", "system"] as const).map((scheme) =>
          h(
            "button",
            {
              type: "button",
              class: `settings-appearance-choice${current === scheme ? " selected" : ""}`,
              "aria-pressed": String(current === scheme),
              "data-key": `appearance-${scheme}`,
              onClick: () => settings.set("desk.theme.scheme", scheme),
            },
            h(
              "span",
              { class: `settings-preview ${scheme}`, "aria-hidden": "true" },
              h("i", {}),
              h("b", {}, h("i", {}), h("i", {}), h("i", {})),
            ),
            h("span", {}, tr(scheme)),
          ),
        ),
      ),
    ),
    h("p", { class: "settings-footnote" }, tr("systemHint")),
    extras.appearance ?? [],
    group(
      "wallpaper",
      row(
        "wallpaper",
        "wallpaperHint",
        select("desk.wallpaper.scene", "wallpaper", [
          ["theme", "wallpaperTheme"],
          ["grid", "wallpaperGrid"],
          ["pond", "wallpaperPond"],
          ["aurora", "wallpaperAurora"],
        ]),
      ),
    ),
    group("appIcons", appColorsRow(settings, language)),
    // How the desk's edges show what they hold (ADR 0816), named in a new desk's first week.
    group(
      "edgesGroup",
      row(
        "edges",
        "edgesHint",
        select(EDGES, "edges", [
          // Five places stay and Eris holds the rest (ADR 0841): the default, offered first.
          ["eris", "edgesEris"],
          ["one", "edgesOne"],
          ["all", "edgesAll"],
        ]),
      ),
      // Words under the edges' buttons for a new desk's first week (ADR 0817).
      row(
        "names",
        "namesHint",
        select(NAMES, "names", [
          ["week", "namesWeek"],
          ["always", "namesAlways"],
          ["off", "namesOff"],
        ]),
      ),
    ),
    // What Accessibility held, as its own group (ADR 0945).
    group(
      "accessibility",
      row(
        "contrast",
        "contrastHint",
        select("desk.theme.contrast", "contrast", [
          ["system", "followSystem"],
          ["normal", "normal"],
          ["high", "high"],
        ]),
      ),
      row(
        "motion",
        "motionHint",
        select("desk.theme.motion", "motion", [
          ["system", "followSystem"],
          ["reduce", "reduce"],
          ["full", "full"],
        ]),
      ),
    ),
  ]);
  return el;
}
