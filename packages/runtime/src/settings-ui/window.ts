/** A runtime-owned system settings window. No app or shell is required to open it. */

import type { Preferences } from "../core/preferences";
import { canonical, comboOf } from "../input";
import { installMarketTools, type MarketToolOptions } from "../policies/app-tools";
import type { DeskContext } from "../policies/context";
import type { KeysPolicy } from "../policies/keys";
import { h, render } from "../shell/dom";
import { mountAccountIdentity } from "./account-identity";
import { defineBrainCommands } from "./brain-commands";
import type { ConnectionsFocus } from "./connections";
import { type SettingsLanguage, settingsText } from "./copy";
import { declaredSearch } from "./declared";
import { FIND as FIND_SETTINGS, settingsResults } from "./find";
import { settingsIcon } from "./icons";
import { defineMarketGet } from "./market-get";
import {
  description,
  findPlace,
  findSections,
  placeOf,
  rowPlace,
  SECTION_NAME,
  type SettingsSection,
  type SettingsTab,
  tabsOf,
} from "./places";
import { type ShownSection, showSection } from "./sections";
import { settingsSidebar } from "./sidebar";

export interface SettingsWindow {
  open(section?: SettingsSection, row?: string, tab?: SettingsTab): void;
  close(): void;
  /** The section shown while the window is open; undefined while it is closed. */
  showing(): SettingsSection | undefined;
  dispose(): void;
}

/** The palette's command: its keys leave the window for the palette (#158 finding 19). */
const PALETTE = "desk.palette.open";

export function installSettingsWindow(
  ctx: DeskContext,
  keys: KeysPolicy,
  preferences: Preferences,
  language: SettingsLanguage,
  notify?: MarketToolOptions["notify"],
): SettingsWindow {
  const { hub } = ctx;
  const { commands, settings } = hub;
  const tr = (key: Parameters<typeof settingsText>[1]) => settingsText(language, key);
  const appName = (id: string) => hub.apps.find((p) => p.id === id)?.manifest?.name ?? id;
  const platform = ctx.shortcuts.platform;
  let selected: SettingsSection = "general";
  /** The tab asked for, until the section shows it. */
  let asked: SettingsTab | undefined;
  let lastFocus: HTMLElement | null = null;
  /** Close the window for what `command` opens, which takes the focus: none is given back. */
  const leaveFor = (command: string, args?: unknown) => {
    lastFocus = null;
    close();
    void commands.run(command, args).catch(() => {});
  };
  let shown: ShownSection | undefined;
  /** The section `shown` is of. */
  let showingSection: SettingsSection | undefined;
  let focus: ConnectionsFocus = {};
  // Who is signed in to endue, first in the sidebar: its one way to the account's settings (#993).
  const identity = mountAccountIdentity(ctx.bridge, language, () => navigate("account"));
  const panels = () => {
    shown?.dispose();
    shown = undefined;
  };
  const close = () => {
    if (!dialog.open) return;
    dialog.close();
    // The focus leaves the window now: when nothing had it before, Chromium keeps it on the hidden
    // search field until the next frame, and a key pressed at once (Esc, then ⌘/) would land there.
    const active = dialog.ownerDocument.activeElement;
    if (active instanceof HTMLElement && dialog.contains(active)) active.blur();
  };
  const launcher = h(
    "button",
    {
      class: "desk-settings-launcher",
      type: "button",
      "aria-label": tr("openHint"),
      title: tr("openHint"),
      onClick: () => open(),
    },
    settingsIcon("general", 20),
  );
  const title = h("h1", { id: "desk-settings-title" });
  const subtitle = h("p", { class: "settings-description" });
  const tabs = h("div", { class: "settings-tabs-slot" });
  const body = h("div", { class: "settings-content" });
  const status = h("span", { role: "status", "aria-live": "polite" });
  const retry = h(
    "button",
    {
      type: "button",
      class: "btn btn-xs btn-outline",
      hidden: true,
      onClick: () => preferences.save(),
    },
    tr("retry"),
  );
  const extra = () => declaredSearch(hub, undefined, platform);
  const sidebar = settingsSidebar({
    language,
    identity,
    close,
    navigate: (section) => navigate(section),
    onSearch: () => {
      // The section shown stays while the words are in it, at the tab that has them.
      const places = findPlace(search.value, extra());
      const place = places.find((p) => p.section === selected) ?? places[0];
      if (place) {
        selected = place.section;
        asked = place.tab;
      }
      draw();
    },
  });
  const { search } = sidebar;
  const dialog = h(
    "dialog",
    { class: "desk-settings", "aria-labelledby": "desk-settings-title", "aria-modal": "true" },
    h(
      "div",
      { class: "desk-columns settings-layout" },
      sidebar.el,
      h(
        "section",
        { class: "desk-pane settings-detail" },
        h("header", { class: "settings-heading" }, title, subtitle, tabs),
        body,
        h("footer", { class: "settings-save-status" }, status, retry),
      ),
    ),
  );
  ctx.root.append(launcher);

  const navigate = (section: SettingsSection, tab?: SettingsTab) => {
    selected = section;
    asked = tab;
    search.value = "";
    draw();
  };
  function draw() {
    // A redraw keeps the tab shown unless another is asked for.
    const tab = asked ?? (shown && selected === showingSection ? shown.tab() : undefined);
    asked = undefined;
    panels();
    const sections = findSections(search.value, extra());
    sidebar.draw(sections, selected);
    title.textContent = tr(SECTION_NAME[selected]);
    subtitle.textContent = tr(description(selected));
    showingSection = selected;
    if (sections.length === 0) {
      render(tabs, () => []);
      render(body, () => [
        h(
          "div",
          { class: "settings-empty" },
          h("h2", {}, tr("noResults")),
          h("p", {}, tr("trySearch")),
        ),
      ]);
      return;
    }
    shown = showSection(selected, tab, {
      ctx,
      keys,
      preferences,
      language,
      query: search.value,
      platform,
      ...(commands.has("desk.apps.open") && {
        // Eris's tools open as the launcher's tiles do (ADR 0840).
        openTool: (app: string) => leaveFor("desk.apps.open", { app }),
      }),
      focus,
      close,
      appName,
    });
    const now = shown;
    render(tabs, () => [now.tabs]);
    render(body, () => [now.el]);
  }
  function open(section?: SettingsSection, row?: string, tab?: SettingsTab) {
    if (!dialog.open) lastFocus = ctx.root.ownerDocument.activeElement as HTMLElement | null;
    if (section) {
      selected = section;
      // Asked for by name, a section opens at its first tab unless another is asked for.
      asked = tab ?? tabsOf(section)[0];
      search.value = "";
    }
    draw();
    if (!dialog.open) {
      void identity.refresh();
      ctx.root.append(dialog);
      dialog.showModal();
    }
    // Opened at a row (the palette's Settings group, #304), the row; at its shortcuts (⌘/), the
    // caret goes where they are searched.
    if (row && shown?.reveal(row)) return;
    const keyboard = shown?.keyboard();
    if (section === "keyboard" && keyboard && shown?.tab() === "keys") keyboard.focusSearch();
    else search.focus();
  }
  /** Open at a place by an id, the old sections' ids too (ADR 0945). */
  const openAt = (id?: unknown, row?: unknown, tab?: unknown) => {
    const place = rowPlace(id, row) ?? placeOf(id, tab);
    open(place?.section, place && typeof row === "string" ? row : undefined, place?.tab);
  };
  const saved = () => {
    status.textContent = tr(preferences.state());
    retry.hidden = preferences.state() !== "error";
  };
  const offSave = preferences.onChange(saved);
  saved();
  dialog.addEventListener("close", () => {
    // The event comes a task after close(): a key that opened the window again in between (Esc,
    // then ⌘/ at once) keeps it open.
    if (dialog.open) return;
    panels();
    dialog.remove();
    lastFocus?.isConnected && lastFocus.focus();
  });
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  // A press outside the window closes it, as it does every other dialog of the desk (ADR 0180). The
  // window's layout fills the dialog, so a press whose target is the dialog itself landed on its
  // backdrop. Both ends of the press: a selection dragged out of a field past the window's edge
  // leaves it open.
  let pressedOutside = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressedOutside = event.target === dialog;
  });
  dialog.addEventListener("click", (event) => {
    if (pressedOutside && event.target === dialog) close();
    pressedOutside = false;
  });
  // Modal editing never runs the desk's window/file commands behind the settings window. The
  // palette's key is the one way out to the rest of the desk: it closes the window and opens it.
  const opensPalette = (combo: string) =>
    commands.has(PALETTE) &&
    keys.keymap
      .resolved()
      .some((b) => b.command === PALETTE && b.chords.length === 1 && b.combo === combo);
  dialog.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.isComposing) return;
    const combo = comboOf(event);
    if (event.key === "Escape" || combo === canonical("Mod+W", platform)) {
      event.preventDefault();
      close();
    } else if (opensPalette(combo)) {
      event.preventDefault();
      leaveFor(PALETTE);
    }
  });
  // General and Appearance are drawn from the settings: a change made elsewhere draws them again.
  // Every other pane follows its own settings.
  const offSettings = settings.onChange((changed) => {
    if (
      dialog.open &&
      (selected === "general" || selected === "appearance") &&
      changed.some(
        (key) =>
          key.startsWith("desk.theme.") ||
          key === "desk.notify.dnd" ||
          key === "desk.wallpaper.scene",
      )
    )
      draw();
  });
  // The Market tab, made once: shown again, a review the person is in goes on.
  const openMarket = () => {
    if (dialog.open && selected === "apps" && shown?.market()) {
      shown.show("market");
      return shown.market();
    }
    open("apps", undefined, "market");
    return shown?.market();
  };
  const define = (id: string, name: string, run: (args: unknown) => void) =>
    commands.define(id, {
      title: name,
      owner: "desk",
      keywords: ["settings", "preferences", "설정", "keyboard", "shortcuts", "단축키"],
      run,
    });
  // Apps turned on or off while the window shows what they declare; Settings › Apps redraws itself.
  const offPolicy = hub.onPolicy(() => {
    if (dialog.open && selected === "advanced") draw();
  });
  const offs = [
    offSave,
    offSettings,
    offPolicy,
    // desk.keys.quit from the CLI, an agent or Eris: no key reaches the window's own handler.
    keys.onQuit(close),
    define("desk.settings.open", tr("title"), (args) => {
      const { section, row, tab } = (args ?? {}) as {
        section?: unknown;
        row?: unknown;
        tab?: unknown;
      };
      openAt(section, row, tab);
    }),
    // The palette's Settings group (#304): the sections and rows, each opening here.
    commands.define(FIND_SETTINGS, {
      title: tr("search"),
      keywords: ["settings", "find", "설정", "찾기"],
      owner: "desk",
      run: (args) => {
        const { query, limit } = (args ?? {}) as { query?: unknown; limit?: unknown };
        const n = typeof limit === "number" && Number.isInteger(limit) ? limit : undefined;
        return {
          results: settingsResults(typeof query === "string" ? query : "", { hub, language }, n),
        };
      },
    }),
    // { group } opens at a group of the list: a window's menu opens its own keys (ADR 0777).
    define("desk.settings.keyboard", tr("shortcuts"), (args) => {
      open("keyboard", undefined, "keys");
      const group = (args as { group?: unknown } | undefined)?.group;
      if (typeof group === "string") shown?.keyboard()?.showGroup(group);
    }),
    // The one screen that manages apps, under ⇧⌘X (ADR 0930).
    define("desk.settings.apps", tr("appsManage"), () => open("apps", undefined, "installed")),
    // Projects, views and connectors lead here to connect a source (ADR 0106).
    define("desk.connectors.open", tr("connections"), (args) => {
      const given = (args ?? {}) as { connector?: unknown; kinds?: unknown };
      focus = {
        ...(typeof given.connector === "string" ? { connector: given.connector } : {}),
        ...(Array.isArray(given.kinds) ? { kinds: given.kinds.map(String) } : {}),
      };
      open("connections");
    }),
    // Every kind the markets offer (ADR 0107), on Apps' Market tab.
    define("desk.market.open", tr("market"), () => open("apps", undefined, "market")),
    // At an app's detail or a group's row, for the person and the desk's own openers (#1838).
    // An open market stays as it is: mounting it again would cancel a review the person is in.
    defineMarketGet(commands, language, (target) => openMarket()?.show(target)),
    installMarketTools(
      ctx.bridge,
      commands,
      (choice) => {
        const market = openMarket();
        if (!market) throw new Error("The market is unavailable");
        return market.requestInstall(choice);
      },
      { language: () => language, notify },
    ),
    define("desk.shell.open-keys", tr("openKeysCommand"), () =>
      open("keyboard", undefined, "keys"),
    ),
    defineBrainCommands(ctx.bridge, commands, () => open("voice", undefined, "brain"), tr),
  ];
  return {
    open,
    close,
    showing: () => (dialog.open ? selected : undefined),
    dispose: () => {
      close();
      panels();
      identity.dispose();
      for (const off of offs) off();
      launcher.remove();
      dialog.remove();
    },
  };
}
