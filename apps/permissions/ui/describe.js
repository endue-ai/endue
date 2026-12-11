// Permissions, durations and callers in plain words, and which requests are broad (CORE-03). Plain data
// in, plain data out, so it is tested without a DOM.

/**
 * @typedef {import("./words.js").Say} Say
 * @typedef {import("@endue-ai/bridge").Permission} Permission
 * @typedef {import("@endue-ai/bridge").GrantDuration} GrantDuration
 * @typedef {import("@endue-ai/bridge").AppInfo} AppInfo
 * @typedef {{ label: string, scope: string }} Described
 * @typedef {{ id: string, name: string, kind: string }} Caller
 */

const list = (/** @type {string[] | undefined} */ items) => (items ?? []).join(", ");

/**
 * Each permission: the id of its words, and its scope (what it reaches) as text.
 * @type {Record<string, [string, (p: any, t: Say) => string]>}
 */
const WORDS = {
  "fs:read": ["perm.fsRead", (p) => list(p.paths)],
  "fs:write": ["perm.fsWrite", (p) => list(p.paths)],
  "proc:spawn": [
    "perm.procSpawn",
    (p, t) =>
      list([
        ...p.commands,
        ...(p.pty ? [t("perm.inTerminal")] : []),
        ...(p.unconfined ? [t("perm.unconfined")] : []),
      ]),
  ],
  "net:fetch": ["perm.netFetch", (p) => list(p.hosts)],
  "net:connect": ["perm.netConnect", (p) => list(p.hosts)],
  "db:connect": ["perm.dbConnect", (p) => list(p.hosts)],
  "web:browse": ["perm.webBrowse", (p, t) => (p.hosts ? list(p.hosts) : t("perm.anySite"))],
  "web:control": ["perm.webControl", (p, t) => (p.hosts ? list(p.hosts) : t("perm.anySite"))],
  "audio:capture": ["perm.audio", (p, t) => (p.wakeWord ? t("perm.wakeWord") : "")],
  "ui:surface": ["perm.uiSurface", () => ""],
  "ui:notify": ["perm.uiNotify", () => ""],
  "app:manage": ["perm.appManage", () => ""],
  "brain:converse": ["perm.brainConverse", () => ""],
  "cmd:invoke": ["perm.cmdInvoke", (p) => list(p.ids)],
  "cmd:advise": ["perm.cmdAdvise", () => ""],
  "settings:read": ["perm.settingsRead", (p) => list(p.keys)],
  "log:read": ["perm.logRead", () => ""],
  "events:subscribe": ["perm.eventsSubscribe", (p) => list(p.names)],
  "perm:manage": ["perm.permManage", () => ""],
  "search:read": ["perm.searchRead", () => ""],
  "search:system": ["perm.searchSystem", () => ""],
  "brain:ask": ["perm.brainAsk", () => ""],
  "data:read": ["perm.dataRead", (p, t) => dataScope(p, t)],
  "connector:manage": ["perm.connectorManage", () => ""],
  "view:manage": ["perm.viewManage", () => ""],
  "update:manage": ["perm.updateManage", () => ""],
  "theme:manage": ["perm.themeManage", () => ""],
  "account:manage": ["perm.accountManage", () => ""],
  "agents:manage": ["perm.agentsManage", () => ""],
  "memory:read": ["perm.memoryRead", () => ""],
  "memory:write": ["perm.memoryWrite", () => ""],
  "studio:manage": ["perm.studioManage", () => ""],
  "computer:see": ["perm.computerSee", (p, t) => (p.apps ? list(p.apps) : t("perm.anyApp"))],
  "computer:control": [
    "perm.computerControl",
    (p, t) => (p.apps ? list(p.apps) : t("perm.anyApp")),
  ],
  "system:read": ["perm.systemRead", () => ""],
  "system:control": ["perm.systemControl", (p, t) => list(p.groups.map(wordOf(GROUPS, t)))],
  "clipboard:read": ["perm.clipboardRead", () => ""],
  "clipboard:write": ["perm.clipboardWrite", () => ""],
};

/** The kinds of the desk's items (data:read), as the person names them. */
const KINDS = {
  event: "perm.kindEvent",
  message: "perm.kindMessage",
  task: "perm.kindTask",
  note: "perm.kindNote",
  file: "perm.kindFile",
  person: "perm.kindPerson",
  entry: "perm.kindEntry",
  metric: "perm.kindMetric",
  run: "perm.kindRun",
  record: "perm.kindRecord",
};

/** What system:control changes, group by group. */
const GROUPS = {
  sound: "perm.groupSound",
  appearance: "perm.groupAppearance",
  display: "perm.groupDisplay",
  session: "perm.groupSession",
  power: "perm.groupPower",
  radios: "perm.groupRadios",
  focus: "perm.groupFocus",
};

/** A name's words from a table, or the name itself when the table does not have it. */
const wordOf =
  (/** @type {Record<string, string>} */ table, /** @type {Say} */ t) =>
  (/** @type {string} */ name) =>
    table[name] ? t(table[name]) : name;

/**
 * data:read: the kinds and sources it reaches; none named is every item.
 * @param {import("@endue-ai/bridge").DataReadPermission} p
 * @param {Say} t
 */
function dataScope(p, t) {
  const kinds = (p.kinds ?? []).map(wordOf(KINDS, t));
  const from = p.sources?.length ? [t("perm.fromSources", { sources: list(p.sources) })] : [];
  return kinds.length || from.length ? list([...kinds, ...from]) : t("perm.anyItem");
}

/**
 * The file manager's name on a `navigator.platform`: Finder, Explorer, or the file manager.
 * @param {string} platform
 * @param {Say} t
 */
export function fileManagerOf(platform, t) {
  if (/^mac/i.test(platform)) return t("fileManager.mac");
  if (/^win/i.test(platform)) return t("fileManager.windows");
  return t("fileManager.other");
}

/**
 * shell:open: links in the browser (the schemes named), files in the file manager (the paths).
 * @param {import("@endue-ai/bridge").ShellOpenPermission} p
 * @param {Say} t
 * @param {string} fileManager
 * @returns {Described}
 */
function describeShell(p, t, fileManager) {
  const schemes = list(p.schemes);
  const label = p.schemes
    ? t(p.paths ? "perm.shellBoth" : "perm.shellLinks", { schemes, fileManager })
    : p.paths
      ? t("perm.shellFiles", { fileManager })
      : t("perm.shellOpen");
  return { label, scope: list(p.paths) };
}

/**
 * What a permission allows and how far its scope reaches. An unknown permission shows its own name.
 * @param {Permission} permission
 * @param {Say} t
 * @param {string} [fileManager] where shell:open shows files: this platform's file manager by default
 * @returns {Described}
 */
export function describePermission(
  permission,
  t,
  fileManager = fileManagerOf(globalThis.navigator?.platform ?? "", t),
) {
  if (permission.permission === "shell:open") return describeShell(permission, t, fileManager);
  const words = WORDS[permission.permission];
  if (!words) return { label: permission.permission, scope: "" };
  return { label: t(words[0]), scope: words[1](permission, t) };
}

/** @type {Record<GrantDuration, string>} */
const DURATIONS = { once: "duration.once", session: "duration.session", always: "duration.always" };

/**
 * @param {GrantDuration} duration
 * @param {Say} t
 */
export function durationLabel(duration, t) {
  return DURATIONS[duration] ? t(DURATIONS[duration]) : duration;
}

/** Programs that run whatever they are told to: a grant for one of them is a grant for any program. */
const OPEN_ENDED = new Set(
  [
    "sh bash zsh fish dash ksh csh tcsh nu pwsh powershell cmd env sudo doas xargs",
    "python python3 node deno bun ruby perl php lua osascript",
  ]
    .join(" ")
    .split(" "),
);

/** The program name of a command or absolute path, without a Windows .exe. */
const programOf = (/** @type {string} */ command) =>
  (command.split(/[/\\]/).pop() ?? command).toLowerCase().replace(/\.exe$/, "");

/** Where a path pattern reaches when it covers a whole disk or home folder ("Disk", "Home"), else null. */
function widePath(/** @type {string} */ path) {
  const root = path.replace(/(\/\*\*|\/\*)+$/, "").replace(/\/$/, "");
  if (root === "" || /^[A-Za-z]:$/.test(root)) return "Disk";
  // biome-ignore lint/suspicious/noTemplateCurlyInString: ${home} is a literal path root
  if (root === "~" || root === "${home}") return "Home";
  return null;
}

/**
 * A sentence for a request whose scope is broad, or null. The spec carries no "broad" mark, so the
 * scope decides: an open-ended program, a host wildcard over a whole top-level domain, a file scope
 * over a disk or the home folder, every command, every caller's settings, or the permissions themselves.
 * @param {Permission} permission
 * @param {Say} t
 * @returns {string | null}
 */
export function broadWarning(permission, t) {
  switch (permission.permission) {
    case "proc:spawn": {
      const program = permission.commands.map(programOf).find((name) => OPEN_ENDED.has(name));
      return program ? t("warn.program", { program }) : null;
    }
    case "net:fetch": {
      const host = permission.hosts.find((h) => /^\*\.[a-z0-9-]+(:[0-9]+)?$/.test(h));
      return host ? t("warn.site", { host: host.slice(1) }) : null;
    }
    case "net:connect": {
      const host = permission.hosts.find((h) => h.startsWith("*.") || !h.includes(":"));
      if (!host) return null;
      return host.startsWith("*.")
        ? t("warn.connectDomain", { host: host.slice(1).replace(/:\d+$/, "") })
        : t("warn.connectPort", { host });
    }
    case "db:connect": {
      const host = permission.hosts.find((h) => h.startsWith("*") || !h.includes(":"));
      if (!host) return null;
      if (host === "*" || host.startsWith("*:")) return t("warn.dbAny");
      return host.startsWith("*.")
        ? t("warn.dbDomain", { host: host.slice(1).replace(/:\d+$/, "") })
        : t("warn.dbPort", { host });
    }
    case "fs:read":
    case "fs:write": {
      const where = permission.paths.map(widePath).find(Boolean);
      if (!where) return null;
      const read = permission.permission === "fs:read";
      if (where === "Disk") return t(read ? "warn.readDisk" : "warn.writeDisk");
      return t(read ? "warn.readHome" : "warn.writeHome");
    }
    case "cmd:invoke":
      return permission.ids.some((id) => id.startsWith("*")) ? t("warn.commands") : null;
    case "settings:read":
      return permission.keys.some((key) => key.startsWith("*")) ? t("warn.settings") : null;
    case "perm:manage":
      return t("warn.perms");
    default:
      return null;
  }
}

/** @type {Record<string, string>} */
const APP_KINDS = { ui: "caller.ui", logic: "caller.logic", tool: "caller.tool" };

/**
 * Who a caller is: an installed app by its manifest name and kind, the desk by its own names, an
 * agent of the brain (`agent:<id>`, ADR 0072) by its id, an MCP server init.yaml lists (`mcp:<name>`,
 * ADR 0098) by its name. The id always travels with the name, so an app cannot pass for another by
 * name.
 * @param {string} id
 * @param {AppInfo[]} apps
 * @param {Say} t
 * @returns {Caller}
 */
export function describeCaller(id, apps, t) {
  const manifest = apps.find((p) => p.id === id)?.manifest;
  if (manifest)
    return { id, name: manifest.name || id, kind: t(APP_KINDS[manifest.kind] ?? "caller.app") };
  if (id === "desk") return { id, name: "endue", kind: t("caller.runtime") };
  if (id === "core") return { id, name: "endue", kind: t("caller.core") };
  if (id.startsWith("agent:"))
    return { id, name: t("caller.agentName", { id: id.slice(6) }), kind: t("caller.agent") };
  if (id.startsWith("mcp:"))
    return { id, name: t("caller.mcpName", { name: id.slice(4) }), kind: t("caller.mcp") };
  return { id, name: id, kind: id.includes(".") ? t("caller.app") : "endue" };
}

/** Whether a caller id is an agent's (`agent:<id>`). @param {string} id */
export const isAgent = (id) => id.startsWith("agent:");
