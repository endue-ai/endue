// Permissions, durations and callers in plain words, and which requests are broad (CORE-03). Plain data
// in, plain data out, so it is tested without a DOM.

/**
 * @typedef {import("@endue-ai/bridge").Permission} Permission
 * @typedef {import("@endue-ai/bridge").GrantDuration} GrantDuration
 * @typedef {import("@endue-ai/bridge").AppInfo} AppInfo
 * @typedef {{ label: string, scope: string }} Described
 * @typedef {{ id: string, name: string, kind: string }} Caller
 */

const list = (/** @type {string[] | undefined} */ items) => (items ?? []).join(", ");

/** @type {Record<string, [string, (p: any) => string]>} */
const WORDS = {
  "fs:read": ["Read files", (p) => list(p.paths)],
  "fs:write": ["Write files", (p) => list(p.paths)],
  "proc:spawn": ["Run programs", (p) => list([...p.commands, ...(p.pty ? ["in a terminal"] : [])])],
  "net:fetch": ["Use the network", (p) => list(p.hosts)],
  "net:connect": ["Connect to other computers", (p) => list(p.hosts)],
  "db:connect": ["Sign in to databases", (p) => list(p.hosts)],
  "web:browse": ["Show web pages", (p) => (p.hosts ? list(p.hosts) : "any site")],
  "web:control": [
    "Read and operate the web pages it shows",
    (p) => (p.hosts ? list(p.hosts) : "any site"),
  ],
  "audio:capture": ["Use the microphone", (p) => (p.wakeWord ? "with the wake word" : "")],
  "ui:surface": ["Open its surfaces", () => ""],
  "ui:notify": ["Show notifications", () => ""],
  "app:manage": ["Manage apps", () => ""],
  "brain:converse": ["Talk to the brain", () => ""],
  "cmd:invoke": ["Run commands", (p) => list(p.ids)],
  "cmd:advise": ["Hook into commands", () => ""],
  "settings:read": ["Read settings", (p) => list(p.keys)],
  "log:read": ["Read the logs", () => ""],
  "events:subscribe": ["Watch desk events", (p) => list(p.names)],
  "perm:manage": ["Manage permissions", () => ""],
};

/**
 * The file manager's name on a `navigator.platform`: Finder, Explorer, or the file manager.
 * @param {string} platform
 */
export function fileManagerOf(platform) {
  if (/^mac/i.test(platform)) return "Finder";
  if (/^win/i.test(platform)) return "Explorer";
  return "the file manager";
}

const FILE_MANAGER = fileManagerOf(globalThis.navigator?.platform ?? "");

/**
 * shell:open: links in the browser (the schemes named), files in the file manager (the paths).
 * @param {import("@endue-ai/bridge").ShellOpenPermission} p
 * @param {string} fileManager
 * @returns {Described}
 */
function describeShell(p, fileManager) {
  const links = p.schemes ? `Open links (${list(p.schemes)}) in your browser` : "";
  const files = p.paths ? `show files in ${fileManager}` : "";
  const label = links && files ? `${links} and ${files}` : links || files || "Open links";
  return { label: label.charAt(0).toUpperCase() + label.slice(1), scope: list(p.paths) };
}

/**
 * What a permission allows and how far its scope reaches. An unknown permission shows its own name.
 * @param {Permission} permission
 * @param {string} [fileManager] where shell:open shows files: this platform's file manager by default
 * @returns {Described}
 */
export function describePermission(permission, fileManager = FILE_MANAGER) {
  if (permission.permission === "shell:open") return describeShell(permission, fileManager);
  const words = WORDS[permission.permission];
  if (!words) return { label: permission.permission, scope: "" };
  return { label: words[0], scope: words[1](permission) };
}

/** @type {Record<GrantDuration, string>} */
const DURATIONS = { once: "Once", session: "This session", always: "Always" };

/** @param {GrantDuration} duration */
export function durationLabel(duration) {
  return DURATIONS[duration] ?? duration;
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

/** Where a path pattern reaches when it covers a whole disk or home folder, else null. */
function widePath(/** @type {string} */ path) {
  const root = path.replace(/(\/\*\*|\/\*)+$/, "").replace(/\/$/, "");
  if (root === "" || /^[A-Za-z]:$/.test(root)) return "on the disk";
  // biome-ignore lint/suspicious/noTemplateCurlyInString: ${home} is a literal path root
  if (root === "~" || root === "${home}") return "in your home folder";
  return null;
}

/**
 * A sentence for a request whose scope is broad, or null. The spec carries no "broad" mark, so the
 * scope decides: an open-ended program, a host wildcard over a whole top-level domain, a file scope
 * over a disk or the home folder, every command, every caller's settings, or the permissions themselves.
 * @param {Permission} permission
 * @returns {string | null}
 */
export function broadWarning(permission) {
  switch (permission.permission) {
    case "proc:spawn": {
      const program = permission.commands.map(programOf).find((name) => OPEN_ENDED.has(name));
      return program ? `It can run any program through ${program}.` : null;
    }
    case "net:fetch": {
      const host = permission.hosts.find((h) => /^\*\.[a-z0-9-]+(:[0-9]+)?$/.test(h));
      return host ? `It can reach every site under ${host.slice(1)}.` : null;
    }
    case "net:connect": {
      const host = permission.hosts.find((h) => h.startsWith("*.") || !h.includes(":"));
      if (!host) return null;
      return host.startsWith("*.")
        ? `It can connect to every computer under ${host.slice(1).replace(/:\d+$/, "")}.`
        : `It can connect to every port of ${host}.`;
    }
    case "db:connect": {
      const host = permission.hosts.find((h) => h.startsWith("*") || !h.includes(":"));
      if (!host) return null;
      if (host === "*" || host.startsWith("*:"))
        return "It can sign in to databases on any computer.";
      return host.startsWith("*.")
        ? `It can sign in to databases on every computer under ${host.slice(1).replace(/:\d+$/, "")}.`
        : `It can sign in to databases on every port of ${host}.`;
    }
    case "fs:read":
    case "fs:write": {
      const where = permission.paths.map(widePath).find(Boolean);
      const verb = permission.permission === "fs:read" ? "read" : "change";
      return where ? `It can ${verb} every file ${where}.` : null;
    }
    case "cmd:invoke":
      return permission.ids.some((id) => id.startsWith("*")) ? "It can run every command." : null;
    case "settings:read":
      return permission.keys.some((key) => key.startsWith("*"))
        ? "It can read the settings of every app."
        : null;
    case "perm:manage":
      return "It can see and revoke every permission, and answer permission requests.";
    default:
      return null;
  }
}

/** @type {Record<string, string>} */
const APP_KINDS = { ui: "UI app", logic: "Logic app", tool: "Tool app" };

/**
 * Who a caller is: an installed app by its manifest name and kind, the desk by its own names, an
 * agent of the brain (`agent:<id>`, ADR 0072) by its id, an MCP server init.yaml lists (`mcp:<name>`,
 * ADR 0098) by its name. The id always travels with the name, so an app cannot pass for another by
 * name.
 * @param {string} id
 * @param {AppInfo[]} apps
 * @returns {Caller}
 */
export function describeCaller(id, apps) {
  const manifest = apps.find((p) => p.id === id)?.manifest;
  if (manifest) return { id, name: manifest.name || id, kind: APP_KINDS[manifest.kind] ?? "App" };
  if (id === "desk") return { id, name: "endue", kind: "Runtime" };
  if (id === "core") return { id, name: "endue", kind: "Core" };
  if (id.startsWith("agent:")) return { id, name: `Agent ${id.slice(6)}`, kind: "Agent" };
  if (id.startsWith("mcp:")) return { id, name: `MCP server ${id.slice(4)}`, kind: "MCP server" };
  return { id, name: id, kind: id.includes(".") ? "App" : "endue" };
}
