// What a process's own command line says: the program it is, the application it belongs to, and
// whether it is the system's.

/** The agent programs the desk knows (`plugins/local-agents/ui/catalog.js`). */
export const AGENT_PROGRAMS = [
  ...["claude", "codex", "gemini", "grok", "qwen", "copilot", "cursor-agent", "opencode"],
];

const INTERPRETERS = new Set(["node", "bun", "deno", "python", "python3"]);
const SCRIPT = /\.(?:js|mjs|cjs|ts|py)$/;

/** The folders of programs the system runs. The ones people run themselves (`/usr/bin`) are not. */
const SYSTEM = {
  macos: ["/System/", "/usr/libexec/", "/usr/sbin/", "/sbin/", "/Library/Apple/"],
  linux: ["/usr/lib/systemd/", "/lib/systemd/", "/usr/libexec/", "/usr/sbin/", "/sbin/"],
};

const basename = (/** @type {string} */ path) => path.slice(path.lastIndexOf("/") + 1);

/** A program's own name; a login shell's starts with a dash. */
const programOf = (/** @type {string} */ command) =>
  basename(command.split(/\s/, 1)[0] ?? "").replace(/^-/, "");

/**
 * The agent program a command line runs, itself or as an interpreter's script.
 * @param {string} command
 * @param {Set<string>} agents
 */
export function agentOf(command, agents) {
  const program = programOf(command);
  if (agents.has(program)) return program;
  if (!INTERPRETERS.has(program)) return undefined;
  const script = command.split(/\s+/, 2)[1] ?? "";
  const name = basename(script).replace(SCRIPT, "");
  return !script.startsWith("-") && agents.has(name) ? name : undefined;
}

/**
 * The application a command line's program is inside of: on macOS the outermost bundle, whose path
 * may hold spaces; on Linux a snap or a mounted AppImage.
 * @param {string} command
 * @param {"macos" | "linux"} platform
 */
export function appOf(command, platform) {
  if (platform === "linux") {
    const [, snap, image] =
      /^(?:\/snap\/(?!bin\/)([^/\s]+)\/|\/tmp\/\.mount_([^/\s]+)\/)/.exec(command) ?? [];
    // A mounted AppImage's folder ends in six letters of its own.
    return snap ?? (image && (image.slice(0, -6) || image));
  }
  const end = command.indexOf(".app/Contents/");
  if (end < 0 || !/^\/(?!bin\/|sbin\/|usr\/)/.test(command)) return undefined;
  // Another path that starts before the bundle's means the bundle is an argument's.
  const path = command.slice(0, end);
  return /[\s=:,]\.{0,2}\//.test(path) ? undefined : basename(path);
}

/** What to call a program: its application's name, or its own. */
export const nameOf = (/** @type {string} */ command, /** @type {"macos" | "linux"} */ platform) =>
  appOf(command, platform) ?? programOf(command);

/** Whether a command line's program is in one of the system's own folders. */
export const isSystem = (
  /** @type {string} */ command,
  /** @type {"macos" | "linux"} */ platform,
) => SYSTEM[platform].some((folder) => command.startsWith(folder));

/**
 * Whether a process is an init process: the one that takes in processes whose parent ended. On
 * Linux the person's own service manager does that for everything it started.
 * @param {number} pid
 * @param {import("./types.js").Process | undefined} process the one with that pid, when it is known
 * @param {"macos" | "linux"} platform
 */
export function isInit(pid, process, platform) {
  if (pid === 1) return true;
  if (platform !== "linux" || process?.ppid !== 1) return false;
  return /^\/\S*\/systemd --user(?:\s|$)/.test(process.command);
}
