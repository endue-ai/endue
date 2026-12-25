/**
 * The settings window's sidebar (ADR 0945), the kit's (`nav.css`): its one control, its name, the
 * search, then the places: the endue account first, then a row per section the search leaves.
 */
import { h, render } from "../shell/dom";
import type { AccountIdentity } from "./account-identity";
import { type SettingsLanguage, settingsText } from "./copy";
import { settingsIcon } from "./icons";
import { SECTION_NAME, type SettingsSection } from "./places";

export interface SettingsSidebar {
  el: HTMLElement;
  search: HTMLInputElement;
  /** Shows the places among `sections`, `selected` as the one the person is at. */
  draw(sections: readonly SettingsSection[], selected: SettingsSection): void;
}

export function settingsSidebar(o: {
  language: SettingsLanguage;
  identity: AccountIdentity;
  close(): void;
  onSearch(): void;
  navigate(section: SettingsSection): void;
}): SettingsSidebar {
  const tr = (key: Parameters<typeof settingsText>[1]) => settingsText(o.language, key);
  const search = h("input", {
    type: "search",
    class: "input desk-search settings-search",
    placeholder: tr("search"),
    "aria-label": tr("search"),
    onInput: o.onSearch,
  });
  const list = h("div", { class: "settings-nav-list" });
  const el = h(
    "aside",
    { class: "desk-sidebar settings-sidebar" },
    // The one control the window has: it neither minimizes nor zooms, so it draws no buttons for that.
    h(
      "div",
      { class: "settings-window-controls" },
      h(
        "button",
        {
          class: "settings-window-close",
          type: "button",
          "aria-label": tr("close"),
          title: tr("close"),
          onClick: o.close,
        },
        settingsIcon("close", 14),
      ),
      h("span", { class: "settings-sidebar-title" }, tr("title")),
    ),
    search,
    h("nav", { class: "desk-nav settings-nav", "aria-label": tr("title") }, o.identity.el, list),
  );
  const draw = (sections: readonly SettingsSection[], selected: SettingsSection) => {
    o.identity.el.hidden = !sections.includes("account");
    o.identity.select(selected === "account");
    render(list, () =>
      sections
        .filter((section) => section !== "account")
        .map((section) =>
          h(
            "button",
            {
              type: "button",
              class: "desk-nav-item settings-nav-item",
              "data-key": `settings-${section}`,
              "aria-current": selected === section ? "page" : undefined,
              onClick: () => o.navigate(section),
            },
            settingsIcon(section),
            h("span", {}, tr(SECTION_NAME[section])),
          ),
        ),
    );
  };
  return { el, search, draw };
}
