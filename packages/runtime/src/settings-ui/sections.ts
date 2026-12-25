/**
 * What the settings window shows for a section (ADR 0945): its pane, or the tabs of a section that has
 * them (Eris, Input, Apps) over one pane each. A tab's pane is made the first time it shows and kept
 * while the section shows, so a row typed into keeps its words across tabs; the Market reads the
 * markets only once its tab shows.
 */
import { attentionRows } from "../attention/rows";
import type { Preferences } from "../core/preferences";
import type { DeskContext } from "../policies/context";
import type { KeysPolicy } from "../policies/keys";
import { h } from "../shell/dom";
import { mountAccount } from "./account";
import { mountAdvanced } from "./advanced";
import { mountApps } from "./apps-manage";
import { mountBrainSettings } from "./brain";
import { type ConnectionsFocus, mountConnections } from "./connections";
import { type SettingsLanguage, settingsText } from "./copy";
import { hearingSettings } from "./eris-hearing-row";
import { type ErisPanes, mountErisVoiceSettings } from "./eris-voice";
import { hasRow, revealRow } from "./find";
import { mountFriendsSettings } from "./friends";
import { mountHandsSettings } from "./hands";
import { type KeyboardPane, mountKeyboard } from "./keyboard";
import { languageRow } from "./language-row";
import { mountMarket } from "./market";
import { marketNoticesRow } from "./market-notices-row";
import { mountMessengerSettings } from "./messenger";
import { settingsPanel } from "./panels";
import { mountPhoneSettings } from "./phone";
import { type SettingsSection, type SettingsTab, TAB_NAME, tabsOf } from "./places";
import { themeSettingsEntry } from "./theme-entry";
import { mountVersion } from "./version";

type Pane = { el: HTMLElement; dispose(): void };
type Market = ReturnType<typeof mountMarket>;

export interface SectionDeps {
  ctx: DeskContext;
  keys: KeysPolicy;
  preferences: Preferences;
  language: SettingsLanguage;
  /** The window's search: Apps narrows its rows to it. */
  query: string;
  platform: DeskContext["shortcuts"]["platform"];
  /** Opens one of Eris's tools as the launcher's tiles do (ADR 0840). */
  openTool?: (app: string) => void;
  focus: ConnectionsFocus;
  /** Closes the window: the theme studio opens in its place. */
  close(): void;
  appName(id: string): string;
}

export interface ShownSection {
  /** The tab list, or null for a section without tabs. */
  tabs: HTMLElement | null;
  el: HTMLElement;
  tab(): SettingsTab | undefined;
  show(tab: SettingsTab): void;
  /** Bring the row of setting `key` into sight, on whichever tab has it. */
  reveal(key: string): boolean;
  keyboard(): KeyboardPane | undefined;
  market(): Market | undefined;
  dispose(): void;
}

export function showSection(
  section: SettingsSection,
  asked: SettingsTab | undefined,
  deps: SectionDeps,
): ShownSection {
  const { ctx, language } = deps;
  const { hub, bridge } = ctx;
  const { settings, commands } = hub;
  const tr = (key: Parameters<typeof settingsText>[1]) => settingsText(language, key);
  const declared = { hub, preferences: deps.preferences, language };
  let keyboard: KeyboardPane | undefined;
  let market: Market | undefined;
  let eris: ErisPanes | undefined;
  const extra: Pane[] = [];
  const kept = <T extends Pane>(pane: T): T => {
    extra.push(pane);
    return pane;
  };
  // Her talk, work and privacy are one mount: each tab shows its part of it.
  const erisPane = (part: "talk" | "work" | "privacy"): Pane => {
    if (!eris) {
      const hearing = ctx.hearing && kept(hearingSettings(ctx.hearing, language));
      // When she speaks (ADR 0630): the room as the core reads it, and a switch per signal.
      const speaks = kept(attentionRows({ settings, bridge, language }));
      const panes = mountErisVoiceSettings({
        settings,
        commands,
        language,
        hub,
        speaks: speaks.el,
        hearing: hearing?.el,
      });
      extra.push({ el: panes.talk, dispose: panes.dispose });
      eris = panes;
    }
    return { el: eris[part], dispose: () => {} };
  };
  const mounts: Partial<Record<SettingsTab, () => Pane>> = {
    talk: () => erisPane("talk"),
    brain: () => mountBrainSettings({ bridge, language }),
    work: () => erisPane("work"),
    privacy: () => erisPane("privacy"),
    keys: () => {
      keyboard = mountKeyboard({
        settings,
        commands,
        contributed: deps.keys.contributed,
        keymap: deps.keys.keymap,
        platform: deps.platform,
        language,
        app: deps.appName,
        bridge,
      });
      return keyboard;
    },
    hands: () => mountHandsSettings({ settings, commands, language }),
    // The one screen that manages apps (ADR 0930).
    installed: () =>
      mountApps({
        ...declared,
        platform: deps.platform,
        ...(deps.openTool && { openTool: deps.openTool }),
        bridge,
        commands,
        query: deps.query,
      }),
    market: () => {
      market = mountMarket({ bridge, language, commands, settings });
      market.el.prepend(marketNoticesRow({ settings, preferences: deps.preferences, language }));
      return market;
    },
  };
  const single = (): Pane => {
    if (section === "account") return mountAccount({ bridge, language });
    if (section === "connections") {
      const connections = mountConnections({ bridge, language, focus: deps.focus });
      // Pairing a phone is a connection too (ADR 0645).
      const phone = mountPhoneSettings({ bridge, language });
      // So is the person's chat with her in their messenger (ADR 0960).
      const messenger = mountMessengerSettings({ bridge, language });
      // And so are the friends whose Erises may write to her (ADR 0963).
      const friends = mountFriendsSettings({ bridge, language });
      const parts = [connections, phone, messenger, friends];
      return {
        el: h("div", { class: "settings-panel-body" }, ...parts.map((part) => part.el)),
        dispose: () => {
          for (const part of parts) part.dispose();
        },
      };
    }
    if (section === "advanced") return mountAdvanced({ declared, commands, bridge });
    if (section === "general") {
      const version = mountVersion({ bridge, commands, language });
      const general = [languageRow({ settings, preferences: deps.preferences, language })];
      return {
        el: settingsPanel("general", settings, language, { version: version.el, general }),
        dispose: () => version.dispose(),
      };
    }
    const appearance = [themeSettingsEntry(commands, deps.close, language)];
    return {
      el: settingsPanel("appearance", settings, language, { appearance }),
      dispose: () => {},
    };
  };

  const tabs = tabsOf(section);
  if (tabs.length === 0) {
    const pane = single();
    return {
      tabs: null,
      el: pane.el,
      tab: () => undefined,
      show: () => {},
      reveal: (key) => revealRow(pane.el, key),
      keyboard: () => undefined,
      market: () => undefined,
      dispose: pane.dispose,
    };
  }

  const shown = new Map<SettingsTab, Pane>();
  const el = h("div", { class: "settings-tab-panes" });
  let current: SettingsTab = asked && tabs.includes(asked) ? asked : (tabs[0] as SettingsTab);
  const buttons = new Map<SettingsTab, HTMLButtonElement>();
  const panel = (tab: SettingsTab): HTMLElement => {
    let pane = shown.get(tab);
    if (!pane) {
      const made = mounts[tab]?.() ?? { el: h("div", {}), dispose: () => {} };
      pane = {
        el: h(
          "div",
          {
            role: "tabpanel",
            id: `settings-panel-${tab}`,
            "aria-labelledby": `settings-tab-${tab}`,
          },
          made.el,
        ),
        dispose: made.dispose,
      };
      shown.set(tab, pane);
      el.append(pane.el);
    }
    return pane.el;
  };
  const show = (tab: SettingsTab) => {
    current = tab;
    panel(tab);
    for (const [id, pane] of shown) pane.el.hidden = id !== tab;
    for (const [id, button] of buttons) {
      const on = id === tab;
      button.classList.toggle("is-selected", on);
      button.setAttribute("aria-selected", String(on));
      button.tabIndex = on ? 0 : -1;
    }
  };
  // Arrows move between the tabs, as a tab list's do; each tab shows as it gets the focus.
  const step = (event: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1, Home: -tabs.length, End: tabs.length }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const at = Math.min(tabs.length - 1, Math.max(0, tabs.indexOf(current) + by));
    const next = tabs[at] as SettingsTab;
    show(next);
    buttons.get(next)?.focus();
  };
  const bar = h(
    "div",
    { class: "segmented settings-tabs", role: "tablist", onKeydown: step },
    tabs.map((tab) => {
      const button = h(
        "button",
        {
          type: "button",
          class: "segment",
          role: "tab",
          id: `settings-tab-${tab}`,
          "aria-controls": `settings-panel-${tab}`,
          "data-tab": tab,
          onClick: () => show(tab),
        },
        tr(TAB_NAME[tab]),
      );
      buttons.set(tab, button);
      return button;
    }),
  );
  show(current);
  return {
    tabs: bar,
    el,
    tab: () => current,
    show,
    reveal: (key) => {
      // The Market has no rows: it is read only when the person opens it.
      const sought = tabs.filter((t) => t !== "market" || shown.has(t));
      const tab = sought.find((t) => hasRow(panel(t), key));
      if (!tab) return false;
      show(tab);
      return revealRow(panel(tab), key);
    },
    keyboard: () => keyboard,
    market: () => market,
    dispose: () => {
      for (const pane of shown.values()) pane.dispose();
      for (const pane of extra) pane.dispose();
    },
  };
}
