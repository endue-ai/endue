/** A runtime-owned system settings window. No app or shell is required to open it. */

import { attentionRows } from "../attention/rows";
import type { Preferences } from "../core/preferences";
import { canonical, comboOf } from "../input";
import { installMarketTools } from "../policies/app-tools";
import type { DeskContext } from "../policies/context";
import type { KeysPolicy } from "../policies/keys";
import { h, render } from "../shell/dom";
import { mountAccount } from "./account";
import { mountAccountIdentity } from "./account-identity";
import { mountBrainSettings } from "./brain";
import { defineBrainCommands } from "./brain-commands";
import { type ConnectionsFocus, mountConnections } from "./connections";
import { type SettingsLanguage, settingsText } from "./copy";
import { appSettings, coreSettings, declaredSearch } from "./declared";
import { hearingSettings } from "./eris-hearing-row";
import { mountErisVoiceSettings } from "./eris-voice";
import { voiceSettings } from "./eris-voice-row";
import { FIND as FIND_SETTINGS, revealRow, settingsResults } from "./find";
import { mountHandsSettings } from "./hands";
import { settingsIcon } from "./icons";
import { initFileRow } from "./init-file";
import { mountKeyboard } from "./keyboard";
import { languageRow } from "./language-row";
import { mountMarket } from "./market";
import { description, findSections, SECTIONS, type SettingsSection, settingsPanel } from "./panels";
import { mountPhoneSettings } from "./phone";
import { themeSettingsEntry } from "./theme-entry";

export interface SettingsWindow {
  open(section?: SettingsSection): void;
  close(): void;
  /** The section shown while the window is open; undefined while it is closed. */
  showing(): SettingsSection | undefined;
  dispose(): void;
}

/** The app whose window turns apps on and off. */
const APP_LIST = "endue.sidebar";
/** The palette's command: its keys leave the window for the palette (#158 finding 19). */
const PALETTE = "desk.palette.open";

export function installSettingsWindow(
  ctx: DeskContext,
  keys: KeysPolicy,
  preferences: Preferences,
  language: SettingsLanguage,
): SettingsWindow {
  const { hub } = ctx;
  const { commands, settings } = hub;
  const tr = (key: Parameters<typeof settingsText>[1]) => settingsText(language, key);
  const appName = (id: string) => hub.apps.find((p) => p.id === id)?.manifest?.name ?? id;
  // Apps are turned on and off in the Apps window; Settings › Apps leads there.
  const appList = () =>
    commands.has("desk.apps.open") && hub.apps.some((p) => p.id === APP_LIST)
      ? () => leaveFor("desk.apps.open", { app: APP_LIST })
      : undefined;
  let selected: SettingsSection = "general";
  let lastFocus: HTMLElement | null = null;
  /** Close the window for what `command` opens, which takes the focus: none is given back. */
  const leaveFor = (command: string, args?: unknown) => {
    lastFocus = null;
    close();
    void commands.run(command, args).catch(() => {});
  };
  let voice: ReturnType<typeof voiceSettings> | undefined;
  let hearing: ReturnType<typeof hearingSettings> | undefined;
  let keyboard: ReturnType<typeof mountKeyboard> | undefined;
  let attention: ReturnType<typeof attentionRows> | undefined;
  let market: ReturnType<typeof mountMarket> | undefined;
  let pane: { el: HTMLElement; dispose(): void } | undefined; // one nothing reaches into
  let focus: ConnectionsFocus = {};
  // Who is signed in to endue, first in the sidebar: its one way to the account's settings (#993).
  const identity = mountAccountIdentity(ctx.bridge, language, () => navigate("account"));
  const panels = () => {
    for (const shown of [voice, hearing, keyboard, attention, market, pane]) shown?.dispose();
    voice = hearing = keyboard = attention = market = pane = undefined;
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
    settingsIcon("general", 21),
  );
  const title = h("h1", { id: "desk-settings-title" });
  const subtitle = h("p", { class: "settings-description" });
  const body = h("div", { class: "settings-content" });
  const status = h("span", { role: "status", "aria-live": "polite" });
  const retry = h(
    "button",
    { type: "button", class: "settings-button", hidden: true, onClick: () => preferences.save() },
    tr("retry"),
  );
  const search = h("input", {
    type: "search",
    placeholder: tr("search"),
    "aria-label": tr("search"),
    onInput: () => {
      const visible = findSections(search.value, declaredSearch(hub));
      if (!visible.includes(selected) && visible[0]) selected = visible[0];
      draw();
    },
  });
  const list = h("div", { class: "settings-nav-list" });
  const nav = h("nav", { class: "settings-nav", "aria-label": tr("title") }, identity.el, list);
  const sidebar = h(
    "aside",
    { class: "settings-sidebar" },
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
          onClick: close,
        },
        settingsIcon("close", 13),
      ),
    ),
    h("div", { class: "settings-sidebar-title" }, tr("title")),
    h("div", { class: "settings-search" }, settingsIcon("search", 15), search),
    nav,
  );
  const dialog = h(
    "dialog",
    { class: "desk-settings", "aria-labelledby": "desk-settings-title", "aria-modal": "true" },
    h(
      "div",
      { class: "settings-layout" },
      sidebar,
      h(
        "section",
        { class: "settings-detail" },
        h("header", { class: "settings-heading" }, title, subtitle),
        body,
        h("footer", { class: "settings-save-status" }, status, retry),
      ),
    ),
  );
  ctx.root.append(launcher);

  const navigate = (section: SettingsSection) => {
    selected = section;
    search.value = "";
    draw();
  };
  function draw() {
    panels();
    const sections = findSections(search.value, declaredSearch(hub));
    identity.el.hidden = !sections.includes("account");
    identity.select(selected === "account");
    const rows = sections.filter((section) => section !== "account");
    render(list, () =>
      rows.map((section) =>
        h(
          "button",
          {
            type: "button",
            class: `menu-item settings-nav-item${selected === section ? " is-selected" : ""}`,
            "data-key": `settings-${section}`,
            "aria-current": selected === section ? "page" : undefined,
            onClick: () => navigate(section),
          },
          h("span", { class: `settings-category-icon ${section}` }, settingsIcon(section)),
          h("span", {}, tr(section)),
        ),
      ),
    );
    title.textContent = tr(selected);
    subtitle.textContent = tr(description(selected));
    render(body, () => {
      if (sections.length === 0)
        return [
          h(
            "div",
            { class: "settings-empty" },
            h("h2", {}, tr("noResults")),
            h("p", {}, tr("trySearch")),
          ),
        ];
      if (selected === "keyboard") {
        keyboard = mountKeyboard({
          settings,
          commands,
          contributed: keys.contributed,
          keymap: keys.keymap,
          platform: ctx.shortcuts.platform,
          language,
          app: appName,
          bridge: ctx.bridge,
        });
        return [keyboard.el];
      }
      if (selected === "hands") {
        pane = mountHandsSettings({ settings, commands, language });
        return [pane.el];
      }
      if (selected === "voice") {
        voice = ctx.voice && voiceSettings(ctx.voice, language);
        hearing = ctx.hearing && hearingSettings(ctx.hearing, language);
        // When she speaks (ADR 0630): the room as the core reads it, and a switch per signal.
        attention = attentionRows({ settings, bridge: ctx.bridge, language });
        const more = [attention.el, voice?.el, hearing?.el].filter((el) => el !== undefined);
        pane = mountErisVoiceSettings({ settings, commands, language, navigate, more, hub });
        return [pane.el];
      }
      if (selected === "brain") {
        pane = mountBrainSettings({ bridge: ctx.bridge, language });
        return [pane.el];
      }
      if (selected === "phone") {
        pane = mountPhoneSettings({ bridge: ctx.bridge, language });
        return [pane.el];
      }
      if (selected === "connections") {
        pane = mountConnections({ bridge: ctx.bridge, language, focus });
        return [pane.el];
      }
      if (selected === "market") {
        market = mountMarket({ bridge: ctx.bridge, language, commands, settings });
        return [market.el];
      }
      if (selected === "account") {
        pane = mountAccount({ bridge: ctx.bridge, language });
        return [pane.el];
      }
      const declared = { hub, preferences, language };
      if (selected === "apps")
        return [appSettings({ ...declared, query: search.value, openApps: appList() })];
      const general =
        selected === "general"
          ? [
              languageRow({ settings, preferences, language }),
              coreSettings(declared),
              initFileRow(ctx.bridge, language),
            ]
          : [];
      const appearance =
        selected === "appearance" ? [themeSettingsEntry(commands, close, language)] : [];
      return [settingsPanel(selected, settings, language, navigate, { general, appearance })];
    });
  }
  function open(section?: SettingsSection, row?: string) {
    if (!dialog.open) lastFocus = ctx.root.ownerDocument.activeElement as HTMLElement | null;
    if (section) {
      selected = section;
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
    if (row && revealRow(body, row)) return;
    if (section === "keyboard" && keyboard) keyboard.focusSearch();
    else search.focus();
  }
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
    if (event.key === "Escape" || combo === canonical("Mod+W", ctx.shortcuts.platform)) {
      event.preventDefault();
      close();
    } else if (opensPalette(combo)) {
      event.preventDefault();
      leaveFor(PALETTE);
    }
  });
  const offSettings = settings.onChange((changed) => {
    if (
      dialog.open &&
      selected !== "keyboard" &&
      // The Market's own row puts a theme in force and goes on (removing it): it redraws itself.
      selected !== "market" &&
      changed.some(
        (key) =>
          key.startsWith("desk.theme.") ||
          key === "desk.notify.dnd" ||
          key === "desk.wallpaper.scene",
      )
    )
      draw();
  });
  const define = (id: string, name: string, run: (args: unknown) => void) =>
    commands.define(id, {
      title: name,
      owner: "desk",
      keywords: ["settings", "preferences", "설정", "keyboard", "shortcuts", "단축키"],
      run,
    });
  // Apps turned on or off while the window shows what they declare.
  const offPolicy = hub.onPolicy(() => {
    if (dialog.open && (selected === "apps" || selected === "general")) draw();
  });
  const offs = [
    offSave,
    offSettings,
    offPolicy,
    // desk.keys.quit from the CLI, an agent or Eris: no key reaches the window's own handler.
    keys.onQuit(close),
    define("desk.settings.open", tr("title"), (args) => {
      const { section, row } = (args ?? {}) as { section?: SettingsSection; row?: unknown };
      const known = section && SECTIONS.includes(section) ? section : undefined;
      open(known, known && typeof row === "string" ? row : undefined);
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
      open("keyboard");
      const group = (args as { group?: unknown } | undefined)?.group;
      if (typeof group === "string") keyboard?.showGroup(group);
    }),
    // Projects, views and connectors lead here to connect a source (ADR 0106).
    define("desk.connectors.open", tr("connections"), (args) => {
      const given = (args ?? {}) as { connector?: unknown; kinds?: unknown };
      focus = {
        ...(typeof given.connector === "string" ? { connector: given.connector } : {}),
        ...(Array.isArray(given.kinds) ? { kinds: given.kinds.map(String) } : {}),
      };
      open("connections");
    }),
    // Every kind the markets offer (ADR 0107).
    define("desk.market.open", tr("market"), () => open("market")),
    installMarketTools(ctx.bridge, commands, (choice) => {
      if (!dialog.open || selected !== "market" || !market) open("market");
      if (!market) throw new Error("The market is unavailable");
      return market.requestInstall(choice);
    }),
    define("desk.shell.open-keys", tr("openKeysCommand"), () => open("keyboard")),
    defineBrainCommands(ctx.bridge, commands, () => open("brain")),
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
