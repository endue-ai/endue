/**
 * What desk.describe answers with: the facts it reads (`Facts`), the answer (`Description`) and the
 * names it gives apps, callers, layers and permissions, in the facts' language (`copy.ts`). Plain
 * data, no DOM.
 */
import type {
  AppInfo,
  CallerGrant,
  CommandInfo,
  KeyBinding,
  Language,
  Permission,
  SettingContribution,
  SystemGroup,
} from "@endue-ai/bridge";
import type { Platform } from "../input";
import type { Layer } from "../settings";
import { andList, type DescribeKey, describeText, wordsIn } from "./copy";

export type DescribeKind = "key" | "command" | "setting" | "app" | "grant";
export const KINDS: readonly DescribeKind[] = ["key", "command", "setting", "app", "grant"];

/** One labelled line of an answer: "App: desk.files (Files), /…/apps/files". */
export interface Fact {
  label: string;
  value: string;
}

/** The answer: one sentence, the facts under it, the file "Open file" shows, and all of it as text. */
export interface Description {
  kind: DescribeKind;
  /** What was asked, as found: the canonical combo of a key, else the id. */
  name: string;
  summary: string;
  lines: Fact[];
  /** A bridge path: the app.json or init.yaml behind the answer. */
  file?: string;
  /** The summary and one `Label: value` line per fact: what Copy copies and the CLI prints. */
  text: string;
}

/** A cmd.list entry; `undo` names the inverse command once the registry has one (#276). */
export type DescribedCommand = CommandInfo & { undo?: string };

/** What the desk knows now, as desk.describe reads it. */
export interface Facts {
  platform: Platform;
  /** The language the answer is written in; English without one. */
  language?: Language;
  /** The registry as cmd.list answers it: the commands that can run now. */
  commands: DescribedCommand[];
  /** Every binding in layer order, the person's (`owner: "person"`) last; a later one of a key wins. */
  keys: Array<KeyBinding & { owner: string }>;
  apps: AppInfo[];
  /** The settings the enabled apps declare, with the app that declares each. */
  declared: Record<string, SettingContribution & { owner: string }>;
  /** The values each layer above the manifest defaults holds. */
  layers: Record<Layer, Record<string, unknown>>;
  /** The profile in force. */
  profile?: string;
  /** Where init.yaml is (init.get's `file`). */
  initFile?: string;
  /** Every grant, when the asker may list them (it holds perm:manage, or it is the person). */
  grants?: CallerGrant[];
  /** Who asked, when the grants are not shown to it. */
  asker?: string;
}

/** The answer from its summary and facts, with its text. */
export function described(
  kind: DescribeKind,
  name: string,
  summary: string,
  lines: Fact[],
  file?: string,
): Description {
  const text = [summary, ...lines.map((fact) => `${fact.label}: ${fact.value}`)].join("\n");
  return { kind, name, summary, lines, ...(file ? { file } : {}), text };
}

export const app = (id: string, f: Facts) => f.apps.find((p) => p.id === id);

/** The app a command belongs to: its provider, or for the desk's own the app its id names. */
export function commandApp(id: string, provider: string | undefined, f: Facts) {
  if (provider && provider !== "desk") return provider;
  const owners = f.apps.filter((p) => id.startsWith(`${p.id}.`)).map((p) => p.id);
  return owners.sort((a, b) => b.length - a.length)[0];
}

/** "desk.files (Files)", or the id alone when the manifest has no name. */
export function appLabel(id: string, f: Facts): string {
  const name = app(id, f)?.manifest?.name;
  return name ? `${id} (${name})` : id;
}

/** "desk.files (Files), /…/apps/files". */
export function appWithFolder(id: string, f: Facts): string {
  const folder = app(id, f)?.folder;
  return folder ? `${appLabel(id, f)}, ${folder}` : appLabel(id, f);
}

/** The app.json of an installed app, when the core named its folder. */
export function manifestFile(id: string | undefined, f: Facts): string | undefined {
  const folder = id ? app(id, f)?.folder : undefined;
  return folder ? `${folder}/app.json` : undefined;
}

const CALLERS: Record<string, DescribeKey> = {
  desk: "caller.desk",
  cli: "caller.cli",
  palette: "caller.palette",
};

/** Who a caller is: an installed app by its name, the desk's own callers by what they are. */
export function callerLabel(id: string, f: Facts): string {
  if (app(id, f)) return appLabel(id, f);
  const own = CALLERS[id];
  return own ? `${id} (${wordsIn(f)(own)})` : id;
}

/** "init.yaml", "profile focus", "this session" or "manifest default". */
export function layerName(layer: Layer | "default", f: Facts): string {
  const say = wordsIn(f);
  if (layer === "init") return "init.yaml";
  if (layer === "profile")
    return f.profile ? say("layer.profile", { id: f.profile }) : say("layer.theProfile");
  return say(layer === "session" ? "layer.session" : "layer.manifest");
}

const PERMISSIONS: Record<Permission["permission"], DescribeKey> = {
  "search:read": "perm.searchRead",
  "search:system": "perm.searchSystem",
  "fs:read": "perm.fsRead",
  "fs:write": "perm.fsWrite",
  "fs:work": "perm.fsWork",
  "proc:spawn": "perm.procSpawn",
  "net:fetch": "perm.netFetch",
  "net:connect": "perm.netConnect",
  "db:connect": "perm.dbConnect",
  "audio:capture": "perm.audioCapture",
  "ui:surface": "perm.uiSurface",
  "ui:notify": "perm.uiNotify",
  "app:manage": "perm.appManage",
  "brain:converse": "perm.brainConverse",
  "brain:ask": "perm.brainAsk",
  "cmd:invoke": "perm.cmdInvoke",
  "cmd:advise": "perm.cmdAdvise",
  "settings:read": "perm.settingsRead",
  "log:read": "perm.logRead",
  "events:subscribe": "perm.eventsSubscribe",
  "perm:manage": "perm.permManage",
  "data:read": "perm.dataRead",
  "connector:manage": "perm.connectorManage",
  "view:manage": "perm.viewManage",
  "shell:open": "perm.shellOpen",
  "update:manage": "perm.updateManage",
  "theme:manage": "perm.themeManage",
  "account:manage": "perm.accountManage",
  "agents:manage": "perm.agentsManage",
  "memory:read": "perm.memoryRead",
  "memory:write": "perm.memoryWrite",
  "studio:manage": "perm.studioManage",
  "computer:see": "perm.computerSee",
  "computer:control": "perm.computerControl",
  "system:read": "perm.systemRead",
  "system:control": "perm.systemControl",
  "clipboard:read": "perm.clipboardRead",
  "clipboard:write": "perm.clipboardWrite",
  "web:browse": "perm.webBrowse",
  "web:control": "perm.webControl",
};

/** What limits a permission, by the wire's name of it. */
const FIELDS: Record<string, DescribeKey> = {
  paths: "field.paths",
  folders: "field.folders",
  access: "field.access",
  commands: "field.commands",
  pty: "field.pty",
  unconfined: "field.unconfined",
  hosts: "field.hosts",
  wakeWord: "field.wakeWord",
  ids: "field.ids",
  keys: "field.keys",
  names: "field.names",
  kinds: "field.kinds",
  sources: "field.sources",
  schemes: "field.schemes",
  apps: "field.apps",
  groups: "field.groups",
};

/** A permission's scope: "paths: ~/Notes/**", or "" when it has none. */
export function scopeText(permission: Permission, language: Language = "en"): string {
  const label = (field: string) => {
    const key = FIELDS[field];
    return key ? describeText(language, key) : field;
  };
  return Object.entries(permission)
    .filter(([field]) => field !== "permission")
    .map(([field, value]) => [label(field), Array.isArray(value) ? value.join(", ") : value])
    .map(([field, value]) => `${field}: ${value}`)
    .join("; ");
}

/** The computer's parts system:control names, in words (ADR 0465, ADR 0470, ADR 0471, ADR 0660). */
const SYSTEM_GROUPS: Record<SystemGroup, DescribeKey> = {
  sound: "group.sound",
  appearance: "group.appearance",
  display: "group.display",
  session: "group.session",
  power: "group.power",
  radios: "group.radios",
  focus: "group.focus",
};

/** What a permission lets its holder do: "write files (paths: ~/Notes/**)". */
export function permissionWords(permission: Permission, language: Language = "en"): string {
  if (permission.permission === "system:control" && permission.groups.length > 0) {
    const parts = permission.groups.map((group) => {
      const key: DescribeKey | undefined = SYSTEM_GROUPS[group];
      return key ? describeText(language, key) : group;
    });
    return describeText(language, "perm.systemGroups", { groups: andList(parts, language) });
  }
  const scope = scopeText(permission, language);
  const key: DescribeKey | undefined = PERMISSIONS[permission.permission];
  const words = key ? describeText(language, key) : permission.permission;
  return scope ? `${words} (${scope})` : words;
}

/** "once", "for this session" or "always". */
export function durationWords(grant: CallerGrant["grant"], language: Language = "en"): string {
  return describeText(language, `duration.${grant.duration}`);
}
