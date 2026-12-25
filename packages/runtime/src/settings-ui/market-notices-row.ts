/**
 * Settings › Market's switches for updates: whether the desk says quietly that market apps have a
 * newer version (desk.market.update-notices, ADR 0913), and whether it installs by itself the
 * updates that change nothing for the person (desk.market.auto-update, ADR 0914). A change is kept
 * as the core settings are and is in force at once; each row shows a change made elsewhere
 * (init.yaml, the CLI, another window). The reads go on either way, as the words say.
 */
import type { Preferences } from "../core/preferences";
import { AUTO_UPDATE } from "../market-auto";
import { UPDATE_NOTICES } from "../market-watch";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import { type SettingsLanguage, settingsText } from "./copy";

export interface NoticesRowDeps {
  settings: Pick<Settings, "get" | "onChange">;
  preferences: Pick<Preferences, "set">;
  language: SettingsLanguage;
}

type Words = "market.updateNotices" | "market.autoUpdate";

export function marketNoticesRow({ settings, preferences, language }: NoticesRowDeps): HTMLElement {
  const shown = new Map<string, () => void>();
  const row = (key: string, words: Words, hint: `${Words}Hint`) => {
    const label = settingsText(language, words);
    const box = h("input", {
      type: "checkbox",
      class: "desk-check",
      role: "switch",
      "aria-label": label,
      "data-key": `setting-${key}`,
      onChange: () => preferences.set(key, box.checked),
    });
    const show = () => {
      box.checked = settings.get<unknown>(key, true) !== false;
    };
    show();
    shown.set(key, show);
    return h(
      "div",
      { class: "settings-row", "data-setting": key },
      h(
        "div",
        { class: "settings-row-label", title: key },
        h("span", {}, label),
        h("p", {}, settingsText(language, hint)),
      ),
      h("div", { class: "settings-declared-control" }, box),
    );
  };
  const rows = h(
    "div",
    { class: "settings-group-rows" },
    row(UPDATE_NOTICES, "market.updateNotices", "market.updateNoticesHint"),
    row(AUTO_UPDATE, "market.autoUpdate", "market.autoUpdateHint"),
  );
  // Until the rows leave the page: they are drawn again with the panel.
  const off = settings.onChange((keys) => {
    if (!rows.isConnected) return off();
    for (const key of keys) shown.get(key)?.();
  });
  return h("section", { class: "settings-group" }, rows);
}
