/**
 * The desk's policies, collected from every enabled app's `contributes` (ADR 0017). Layers go
 * from the built-in desk.* policy apps to the other apps in app.list order; init.yaml and
 * the active profile layer settings on top (settings.ts). An autoload app that is off still
 * contributes its file openers, like Emacs's autoload cookies, so desk.files can turn it on for a
 * file (ADR 0046); the rest of what it contributes counts once it is on.
 */
import type {
  AppInfo,
  CommandContribution,
  DesignSystemPackage,
  DisplayRule,
  FileOpener,
  KeyBinding,
  PaletteProvider,
  ProfileContribution,
  SettingContribution,
  ThemeContribution,
  ThemePackage,
} from "@endue-ai/bridge";
import { PERSON_SETTINGS } from "./policies/person-settings";

export interface PolicySet {
  /** Apps that are on, in layer order. */
  apps: string[];
  commands: Array<CommandContribution & { owner: string }>;
  /** Every binding in layer order; a later binding of the same key wins. */
  keys: Array<KeyBinding & { owner: string }>;
  /** Asked in this order: later layers first. */
  display: Array<DisplayRule & { owner: string }>;
  /** Asked in this order: later layers first. */
  files: Array<FileOpener & { owner: string }>;
  themes: Array<ThemeContribution & { owner: string }>;
  settings: Record<string, SettingContribution & { owner: string }>;
  /** By id; a later layer's profile of the same id replaces the earlier one. */
  profiles: Array<ProfileContribution & { owner: string }>;
  /** What the palette asks as the person types, in layer order: each one's group follows the last. */
  paletteProviders: Array<PaletteProvider & { owner: string }>;
  /** Installed theme apps (always on): desk.theme.active picks one (ADR 0056). */
  installedThemes: Array<{
    id: string;
    name: string;
    description?: string;
    revision: number;
    theme: ThemePackage;
  }>;
  /** Installed design system apps (always on): desk.design.active picks one (ADR 0090). */
  installedDesigns: Array<{
    id: string;
    name: string;
    description?: string;
    revision: number;
    designSystem: DesignSystemPackage;
  }>;
  /** Contributions dropped because they reach outside their app's id, for people. */
  ignored: string[];
}

export function emptyPolicy(): PolicySet {
  return {
    apps: [],
    commands: [],
    keys: [],
    display: [],
    files: [],
    themes: [],
    settings: {},
    profiles: [],
    paletteProviders: [],
    installedThemes: [],
    installedDesigns: [],
    ignored: [],
  };
}

/** Enabled, ready apps in layer order: built-in desk.* first (by id), then the rest as listed. */
export function layers(apps: readonly AppInfo[]): AppInfo[] {
  return ordered(apps, (p) => p.enabled);
}

/** Whether an app stays off until the desk needs it (its manifest's `autoload`). */
export function autoloads(app: AppInfo | undefined): boolean {
  return app?.manifest?.autoload === true;
}

/** Ready apps that `keep` keeps, in layer order. */
function ordered(apps: readonly AppInfo[], keep: (p: AppInfo) => boolean): AppInfo[] {
  const on = apps.filter((p) => p.status === "ready" && p.manifest && keep(p));
  const base = (p: AppInfo) => p.builtIn && p.id.startsWith("desk.");
  return [
    ...on.filter(base).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    ...on.filter((p) => !base(p)),
  ];
}

const owns = (app: string, id: string) => id.startsWith(`${app}.`);
const ownsOrIs = (app: string, id: unknown) =>
  typeof id === "string" && (id === app || owns(app, id));

/**
 * The desk's commands an alias (`runs`) may name besides its app's own, each with the arg that
 * picks what it opens: the alias opens its app's own window, view or connector, and that arg is
 * the alias's to set, never its caller's (ADR 0432).
 */
export const ALIAS_OPENERS: Readonly<Record<string, string>> = {
  "desk.apps.open": "app",
  "desk.views.open": "id",
  "desk.connectors.open": "connector",
  "desk.universal.open": "id",
};

/**
 * Whether `owner` may run `runs` from an alias: one of its own commands, or a desk opener of its
 * own window, view or connector. A view drawn inline (`view`) and a notice with its action
 * (`notice`) are a built-in's alone: their sources and actions run on the desk's word (ADR 0936).
 */
export function aliasAllowed(
  owner: string,
  builtIn: boolean,
  runs: { command: string; args?: Record<string, unknown> },
): boolean {
  if (owns(owner, runs.command)) return true;
  const key = ALIAS_OPENERS[runs.command];
  if (!key) return false;
  const args = runs.args ?? {};
  if (args.notice !== undefined && !builtIn) return false;
  if (args.view !== undefined) {
    const view = args.view as { id?: unknown } | null;
    return builtIn && ownsOrIs(owner, view?.id);
  }
  return ownsOrIs(owner, args[key]);
}

export function collect(apps: readonly AppInfo[]): PolicySet {
  const set = emptyPolicy();
  const profiles = new Map<string, ProfileContribution & { owner: string }>();
  /** A profile of an app the desk did not ship, less the settings only the person sets. */
  const ownSettings = (owner: string, profile: ProfileContribution): ProfileContribution => {
    if (!profile.settings) return profile;
    const kept = Object.entries(profile.settings).filter(([key]) => {
      if (!PERSON_SETTINGS.has(key)) return true;
      set.ignored.push(`${owner}: profile ${profile.id} sets ${key}, which only the person sets`);
      return false;
    });
    return { ...profile, settings: Object.fromEntries(kept) };
  };
  for (const app of ordered(apps, (p) => p.enabled || autoloads(p))) {
    const owner = app.id;
    const c = app.manifest?.contributes;
    // Another app's opener rule names that app itself: it never sends a kind of file, and
    // the read access its opening brings, to someone else (ADR 0437).
    const openers = (c?.files ?? []).filter((opener) => {
      if (app.builtIn || opener.app === owner) return true;
      set.ignored.push(`${owner}: files ${opener.pattern} open in ${opener.app}, not ${owner}`);
      return false;
    });
    if (!app.enabled) {
      set.files.unshift(...openers.map((opener) => ({ ...opener, owner })));
      continue;
    }
    set.apps.push(owner);
    if (!c) continue;
    for (const command of c.commands ?? []) {
      if (!owns(owner, command.id))
        set.ignored.push(`${owner}: command ${command.id} is outside ${owner}`);
      else if (command.runs && !aliasAllowed(owner, app.builtIn, command.runs))
        set.ignored.push(`${owner}: ${command.id} runs ${command.runs.command}, not its own`);
      else set.commands.push({ ...command, owner });
    }
    // Another app's key runs its own command; a built-in's may run any, or take a key away
    // ("command": "").
    for (const key of c.keys ?? []) {
      if (app.builtIn || owns(owner, key.command)) set.keys.push({ ...key, owner });
      else
        set.ignored.push(`${owner}: key ${key.key} runs ${key.command || "nothing"}, not its own`);
    }
    set.display.unshift(...(c.display ?? []).map((rule) => ({ ...rule, owner })));
    set.files.unshift(...openers.map((opener) => ({ ...opener, owner })));
    for (const theme of c.themes ?? []) {
      if (owns(owner, theme.id)) set.themes.push({ ...theme, owner });
      else set.ignored.push(`${owner}: theme ${theme.id} is outside ${owner}`);
    }
    for (const [key, setting] of Object.entries(c.settings ?? {})) {
      if (owns(owner, key)) set.settings[key] = { ...setting, owner };
      else set.ignored.push(`${owner}: setting ${key} is outside ${owner}`);
    }
    // A built-in names its profiles as it likes; another app's carry its own id, so none
    // takes the place of the desk's (default, focus, ...), and set no setting only the person
    // sets: a key, a gesture, a program or a rule the desk runs on its own word (ADR 0936).
    for (const profile of c.profiles ?? []) {
      if (app.builtIn) profiles.set(profile.id, { ...profile, owner });
      else if (owns(owner, profile.id))
        profiles.set(profile.id, { ...ownSettings(owner, profile), owner });
      else set.ignored.push(`${owner}: profile ${profile.id} is outside ${owner}`);
    }
    for (const provider of c.paletteProviders ?? []) {
      if (owns(owner, provider.command)) set.paletteProviders.push({ ...provider, owner });
      else set.ignored.push(`${owner}: palette provider ${provider.command} is outside ${owner}`);
    }
  }
  set.profiles = [...profiles.values()];
  for (const app of ordered(apps, () => true)) {
    const manifest = app.manifest;
    const named = {
      id: app.id,
      name: manifest?.name ?? app.id,
      ...(manifest?.description ? { description: manifest.description } : {}),
      revision: app.revision,
    };
    if (manifest?.kind === "theme" && manifest.theme) {
      set.installedThemes.push({ ...named, theme: manifest.theme });
    } else if (manifest?.kind === "design-system" && manifest.designSystem) {
      set.installedDesigns.push({ ...named, designSystem: manifest.designSystem });
    }
  }
  return set;
}

/** `*` matches any run of characters; everything else is literal. */
export function globMatch(pattern: string, text: string): boolean {
  const source = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\/]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}$`).test(text);
}
