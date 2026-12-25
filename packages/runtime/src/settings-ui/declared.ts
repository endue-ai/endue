/**
 * Rows drawn from what is declared (`contributes.settings`, CORE_SETTINGS): Settings › Apps for
 * every enabled app, and Advanced's rows for core settings no hand-written panel shows, under the
 * words this catalog has for them (`declared-words.ts`), or else their key and description. An edit
 * is in force at once in the runtime's settings and kept in the preferences record, as the core
 * settings are (specs/runtime/v0/settings.md). Arrays and objects are left to init.yaml.
 */
import { LANGUAGES, type SettingContribution } from "@endue-ai/bridge";
import { windowTitle } from "../app-title-messages";
import { ATTENTION_SETTINGS } from "../attention/settings";
import { BRIEFING_DRAWN } from "../briefing/settings";
import { CORE_SETTINGS, PERSONAL_KEYS, SEQUENCE_TIMEOUT } from "../core/defaults";
import type { Preferences } from "../core/preferences";
import { CHECK_SETTINGS } from "../eris/check";
import { PROGRESS_SETTINGS } from "../eris/progress-settings";
import { THREADS_SETTINGS } from "../eris/threads-settings";
import type { PolicyHub } from "../hub";
import { detectPlatform, type Platform } from "../input";
import { ISLANDS_SETTINGS } from "../islands/settings";
import { MARKET_AUTO_SETTINGS } from "../market-auto";
import { MARKET_WATCH_SETTINGS } from "../market-watch";
import { LANGUAGE_SETTING } from "../policies/language";
import { SEEN_SETTINGS } from "../seen/settings";
import { schemaFits } from "../settings";
import { h } from "../shell/dom";
import { EDGES } from "../shell/edges";
import { NAMES } from "../shell/names";
import { TIDY_SETTINGS } from "../tidy/settings";
import { WORK_SETTINGS } from "../work/settings";
import { APP_COLORS } from "./app-colors-row";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";
import { choiceName, coreWords, plainDescription, settingTitle } from "./declared-words";
import { erisTools, erisToolsGroup, erisToolsWords, toolMatches } from "./eris-tools";
import { jumpHeading, jumpIndex } from "./jump";
import type { ExtraWords } from "./places";

export interface DeclaredDeps {
  hub: Pick<PolicyHub, "policy" | "apps" | "settings">;
  preferences: Pick<Preferences, "set">;
  language: SettingsLanguage;
  /** The window's search: while it holds words, only the rows matching all of them show. */
  query?: string;
  /** Open one of Eris's tools (`desk.apps.open`); without it Settings › Apps lists none. */
  openTool?: (app: string) => void;
  /** The OS the desk runs on: some of Eris's tools are macOS's only. */
  platform?: Platform;
}

/** Core settings a hand-written panel already shows; General's Language row is language-row.ts. */
const DRAWN = new Set([
  LANGUAGE_SETTING,
  PERSONAL_KEYS,
  SEQUENCE_TIMEOUT,
  "desk.theme.scheme",
  "desk.theme.contrast",
  "desk.theme.motion",
  APP_COLORS,
  "desk.notify.dnd",
  "desk.wallpaper.scene",
  // Settings › Appearance's Desk edges (panels.ts, ADR 0816, ADR 0817).
  EDGES,
  NAMES,
  "desk.eris.approvals",
  "desk.eris.send-pause",
  // Eris › Work's rules in a folder (eris-work.ts, ADR 0892).
  ...Object.keys(WORK_SETTINGS),
  // Settings › Eris voice (eris-voice.ts).
  "desk.eris.hey",
  "desk.eris.follow-up",
  "desk.eris.earcons",
  "desk.eris.hud",
  "desk.eris.island",
  // Settings › Eris voice › When she speaks (attention/rows.ts).
  ...Object.keys(ATTENTION_SETTINGS),
  // Settings › Eris voice's Speaking first (eris-feed.ts, ADR 0625).
  "desk.eris.feed.calendar",
  "desk.eris.feed.mail",
  "desk.eris.feed.system",
  "desk.eris.feed.usage",
  "desk.eris.feed.traffic",
  "desk.eris.feed.daily-limit",
  "desk.eris.feed.meeting-lead",
  "desk.eris.feed.habits",
  "desk.eris.feed.content-on-speakers",
  "desk.eris.feed.quiet",
  "desk.eris.feed.pace",
  "desk.eris.feed.pace-stretch",
  "desk.eris.feed.pace-night",
  "desk.eris.context",
  "desk.eris.context-skip",
  // Settings › Eris voice's What was on screen (eris-seen.ts, ADR 0852).
  ...Object.keys(SEEN_SETTINGS),
  // Settings › Market's Update notices (market-notices-row.ts, ADR 0913).
  ...Object.keys(MARKET_WATCH_SETTINGS),
  ...Object.keys(MARKET_AUTO_SETTINGS),
  // Settings › Eris voice's How Eris is doing (eris-metrics.ts, ADR 0666).
  "desk.eris.metrics",
  "desk.eris.address",
  "desk.eris.talk",
  "desk.eris.answers",
  "desk.eris.volume",
  "desk.eris.words",
  // Settings › Eris voice's Briefing (eris-briefing.ts, ADR 0626).
  ...BRIEFING_DRAWN,
  // Settings › Eris voice's Progress (eris-progress.ts, ADR 0670), with her check (ADR 0671).
  ...Object.keys(PROGRESS_SETTINGS),
  ...Object.keys(CHECK_SETTINGS),
  // Settings › Eris voice's Work display (eris-threads.ts, ADR 0767).
  ...Object.keys(THREADS_SETTINGS),
  // Settings › Eris voice's Work islands (eris-islands.ts, ADR 0800).
  ...Object.keys(ISLANDS_SETTINGS),
  ...Object.keys(TIDY_SETTINGS),
  // Settings › Hand gestures (hands.ts).
  "desk.hands.enabled",
  "desk.hands.sensitivity",
  "desk.hands.hand",
]);
const SHOWN = new Set(["boolean", "string", "integer", "number"]);

interface Entry {
  key: string;
  setting: SettingContribution;
  title: string;
  /** What it does, as the row says it. */
  hint: string;
  /** What the search looks in: the app, the key, the title and the description. */
  words: string;
}
interface Group {
  id: string;
  name: string;
  entries: Entry[];
}

function entry(
  key: string,
  owner: string,
  setting: SettingContribution,
  context: string,
  language?: SettingsLanguage,
): Entry {
  // The search asks with no language: its words are in every language either way.
  const own = owner === "desk" ? coreWords(key, language ?? "en") : undefined;
  const title = own?.title ?? settingTitle(key, owner);
  const hint = own?.hint ?? plainDescription(setting.description ?? "");
  // Found by its words in every language, and by its key.
  const words = [context, key, title, setting.description ?? "", ...(own?.known ?? [])]
    .join(" ")
    .toLowerCase();
  return { key, setting, title, hint, words };
}

/** The enabled apps' settings, one group per app by name; keys the core declares stay out. */
function appGroups(hub: DeclaredDeps["hub"]): Group[] {
  const groups = new Map<string, Group>();
  for (const [key, { owner, ...setting }] of Object.entries(hub.policy.settings)) {
    if (Object.hasOwn(CORE_SETTINGS, key) || !SHOWN.has(setting.kind)) continue;
    let group = groups.get(owner);
    if (!group) {
      const name = hub.apps.find((p) => p.id === owner)?.manifest?.name ?? owner;
      group = { id: owner, name, entries: [] };
      groups.set(owner, group);
    }
    group.entries.push(entry(key, owner, setting, `${group.name} ${owner}`));
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function coreEntries(
  declared: Record<string, SettingContribution>,
  language?: SettingsLanguage,
): Entry[] {
  return Object.entries(declared)
    .filter(([key, setting]) => !DRAWN.has(key) && SHOWN.has(setting.kind))
    .map(([key, setting]) => entry(key, "desk", setting, "", language));
}

/** The words the window's search finds Apps and Advanced's generated rows by, Eris's tools' too. */
export function declaredSearch(
  hub: DeclaredDeps["hub"],
  declared: Record<string, SettingContribution> = CORE_SETTINGS,
  platform: Platform = detectPlatform(),
): ExtraWords {
  return {
    "apps/installed": [
      // Every installed app by its name and id: its row and detail are here (ADR 0930).
      ...hub.apps.map((app) => `${windowTitle(app)} ${app.id}`.toLowerCase()),
      ...appGroups(hub).flatMap((group) => group.entries.map((e) => e.words)),
      erisToolsWords(hub.apps, platform, LANGUAGES),
    ].join(" "),
    advanced: coreEntries(declared)
      .map((e) => e.words)
      .join(" "),
  };
}

/** A row the window draws from what is declared, as the palette finds it (`find.ts`, #304). */
export interface DeclaredRow {
  key: string;
  title: string;
  /** The app's name; empty for Advanced's rows. */
  group: string;
  section: "apps" | "advanced";
  words: string;
}

/** Every row Settings › Apps and Advanced draw from what is declared, named in `language`. */
export function declaredRows(
  hub: DeclaredDeps["hub"],
  declared: Record<string, SettingContribution> = CORE_SETTINGS,
  language?: SettingsLanguage,
): DeclaredRow[] {
  const row = (e: Entry, group: string, section: DeclaredRow["section"]) => ({
    key: e.key,
    title: e.title,
    group,
    section,
    words: e.words,
  });
  return [
    ...appGroups(hub).flatMap((g) => g.entries.map((e) => row(e, g.name, "apps"))),
    ...coreEntries(declared, language).map((e) => row(e, "", "advanced")),
  ];
}

/** The control for one setting's kind; `show` puts the value in force back in it. */
function control(e: Entry, commit: (value: unknown) => void) {
  const { key, setting, title } = e;
  const props = { "aria-label": title, "data-key": `setting-${key}` };
  if (setting.kind === "boolean") {
    const box = h("input", {
      ...props,
      type: "checkbox",
      class: "desk-check",
      role: "switch",
      onChange: () => commit(box.checked),
    });
    const show = (value: unknown) => {
      box.checked = value === true;
    };
    return { el: box, show };
  }
  if (setting.kind === "string" && setting.choices) {
    const select = h(
      "select",
      { ...props, class: "input desk-select", onChange: () => commit(select.value) },
      setting.choices.map((choice) => h("option", { value: choice }, choiceName(choice))),
    );
    const show = (value: unknown) => {
      select.value = String(value);
    };
    return { el: select, show };
  }
  const numeric = setting.kind !== "string";
  const field = h("input", {
    ...props,
    class: "input",
    type: numeric ? "number" : "text",
    ...(numeric
      ? {
          step: setting.kind === "integer" ? "1" : "any",
          min: setting.minimum,
          max: setting.maximum,
        }
      : { spellcheck: "false", autocomplete: "off" }),
    onChange: () => {
      const typed = field.value.trim();
      const value = numeric ? (typed === "" ? Number.NaN : Number(typed)) : field.value;
      if (schemaFits(setting, value)) {
        field.removeAttribute("aria-invalid");
        commit(value);
      } else field.setAttribute("aria-invalid", "true");
    },
  });
  const show = (value: unknown) => {
    field.value = value === undefined || value === null ? "" : String(value);
    field.removeAttribute("aria-invalid");
  };
  return { el: field, show };
}

function row(e: Entry, { hub: { settings }, preferences, language }: DeclaredDeps): HTMLElement {
  const { key, setting } = e;
  const field = control(e, (value) => {
    preferences.set(key, value);
    sync();
  });
  const reset = h(
    "button",
    {
      type: "button",
      class: "btn btn-xs btn-outline",
      "data-key": `reset-${key}`,
      onClick: () => {
        settings.reset(key);
        sync();
      },
    },
    settingsText(language, "reset"),
  );
  function sync() {
    field.show(settings.get(key, setting.default));
    reset.hidden = !Object.hasOwn(settings.layer("session"), key);
  }
  sync();
  // A person reads the title and what it does; the key init.yaml takes is the search's and the title's.
  return h(
    "div",
    { class: "settings-row desk-setting", "data-setting": key },
    h(
      "div",
      { class: "settings-row-label", title: key },
      h("span", {}, e.title),
      e.hint ? h("p", {}, e.hint) : null,
    ),
    h("div", { class: "settings-declared-control" }, reset, field.el),
  );
}

const group = (title: string, rows: HTMLElement[], app?: string) =>
  h(
    "section",
    { class: "settings-group", "data-app": app },
    app ? jumpHeading("h3", app, title) : h("h3", {}, title),
    h("div", { class: "settings-group-rows" }, rows),
  );

/** Settings › Apps below its installed apps (apps-manage.ts): Eris's tools, an index of the apps,
 * and every enabled app's settings, narrowed to the search's rows. */
export function appSettings(deps: DeclaredDeps): HTMLElement {
  const { language, openTool, platform = detectPlatform() } = deps;
  const tr = (key: SettingsCopy) => settingsText(language, key);
  const groups = appGroups(deps.hub);
  const tools = openTool ? erisTools(deps.hub.apps, language, platform) : [];
  const words = (deps.query ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matching = (e: Entry) => words.every((word) => e.words.includes(word));
  // A search that found the section by its own name (Apps) narrows nothing.
  const narrowed =
    groups.some((g) => g.entries.some(matching)) || tools.some((t) => toolMatches(t, words));
  const el = h("div", { class: "settings-panel-body" });
  // Eris's tools come first: the launcher has no tile for them (ADR 0840).
  const toolGroup =
    openTool &&
    erisToolsGroup({
      apps: deps.hub.apps,
      language,
      platform,
      open: openTool,
      shown: narrowed ? tools.filter((t) => toolMatches(t, words)) : tools,
    });
  if (toolGroup) el.append(toolGroup);
  const shown = groups
    .map((g) => ({ ...g, entries: narrowed ? g.entries.filter(matching) : g.entries }))
    .filter((g) => g.entries.length > 0);
  const jump = jumpIndex(tr("jumpTo"), shown, () => el);
  if (jump) el.append(jump);
  for (const g of shown)
    el.append(
      group(
        g.name,
        g.entries.map((e) => row(e, deps)),
        g.id,
      ),
    );
  if (groups.length === 0) el.append(h("p", { class: "settings-footnote" }, tr("appsEmpty")));
  return el;
}

/** Advanced's rows for core settings no hand-written panel shows; null when there are none. */
export function coreSettings(
  deps: DeclaredDeps,
  declared: Record<string, SettingContribution> = CORE_SETTINGS,
): HTMLElement | null {
  const entries = coreEntries(declared, deps.language);
  if (entries.length === 0) return null;
  return group(
    settingsText(deps.language, "deskSettings"),
    entries.map((e) => row(e, deps)),
  );
}
