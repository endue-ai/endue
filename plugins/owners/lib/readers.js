// What to run on each platform and how to read its answer. A reader is data and a pure function:
// the program by its full path, the environment its answer is read in, its arguments, and `parse`.
// The plugin that imports the library runs the programs, under its own permissions.
import { parseLsofFolders, parsePwdx } from "./folders.js";
import { parseProject, parseTools } from "./git.js";
import { parseLsofListeners, parseSs } from "./listeners.js";
import { parseProcesses } from "./table.js";

/**
 * @template T
 * @typedef {import("./types.js").Reader<T>} Reader
 */

// Dates and decimals as the parsers know them, and names that are not ASCII left as they are: in
// another locale ps writes its dates differently, and in C lsof and ps escape those names.
const MACOS = { LC_ALL: "en_US.UTF-8" };
const LINUX = { LC_ALL: "C.UTF-8" };

const PS_MACOS = "pid=,ppid=,pgid=,sess=,tty=,user=,lstart=,pcpu=,rss=,command=";
const PS_LINUX = "pid=,ppid=,pgid=,sid=,tty=,user:64=,lstart=,pcpu=,rss=,args=";

/** Every process, or only those of `pids`. */
function ps(/** @type {string} */ columns, /** @type {number[]} */ pids = []) {
  return ["-ww", "-o", columns, ...(pids.length > 0 ? ["-p", pids.join(",")] : ["-A"])];
}

/**
 * The work tree a `folder` is in. No file watcher is asked or started for it.
 * @param {Record<string, string>} env
 * @returns {Reader<import("./types.js").Project | null>}
 */
const project = (env) => ({
  ...{ program: "/usr/bin/git", env, parse: parseProject },
  args: ({ folder = "/" } = {}) => [
    ...["-C", folder, "-c", "core.fsmonitor=false", "rev-parse", "--path-format=absolute"],
    ...["--show-toplevel", "--git-dir", "--git-common-dir", "--abbrev-ref", "HEAD"],
  ],
});

/**
 * The readers of each platform. `processes` and `folders` narrow to `pids`, `listeners` to a
 * `port`; `project` reads one `folder`. pwdx has no way to ask for every process, so on Linux
 * `folders` needs the pids. `tools` (macOS) comes before the first `project`: without the developer
 * tools, git's program there asks to install them.
 */
export const READERS = {
  macos: {
    /** @type {Reader<import("./types.js").Process[]>} */
    processes: {
      ...{ program: "/bin/ps", env: MACOS, parse: parseProcesses },
      args: ({ pids } = {}) => ps(PS_MACOS, pids),
    },
    /** @type {Reader<import("./types.js").Folder[]>} */
    folders: {
      ...{ program: "/usr/sbin/lsof", env: MACOS, parse: parseLsofFolders },
      args: ({ pids = [] } = {}) => [
        ...["-a", "-nP", "-d", "cwd", "-Fn"],
        ...(pids.length > 0 ? ["-p", pids.join(",")] : []),
      ],
    },
    /** @type {Reader<import("./types.js").Listener[]>} */
    listeners: {
      ...{ program: "/usr/sbin/lsof", env: MACOS, parse: parseLsofListeners },
      args: ({ port } = {}) => [
        ...["-nP", port ? `-iTCP:${port}` : "-iTCP", "-sTCP:LISTEN", "-Fpnt"],
      ],
    },
    project: project(MACOS),
    /** @type {Reader<boolean>} */
    tools: {
      ...{ program: "/usr/bin/xcode-select", env: MACOS, parse: parseTools },
      args: () => ["-p"],
    },
  },
  linux: {
    /** @type {Reader<import("./types.js").Process[]>} */
    processes: {
      ...{ program: "/usr/bin/ps", env: LINUX, parse: parseProcesses },
      args: ({ pids } = {}) => ps(PS_LINUX, pids),
    },
    /** @type {Reader<import("./types.js").Folder[]>} */
    folders: {
      ...{ program: "/usr/bin/pwdx", env: LINUX, parse: parsePwdx },
      args: ({ pids = [] } = {}) => pids.map(String),
    },
    /** @type {Reader<import("./types.js").Listener[]>} */
    listeners: {
      ...{ program: "/usr/bin/ss", env: LINUX, parse: parseSs },
      args: ({ port } = {}) => [
        ...["-H", "-l", "-t", "-n", "-p"],
        ...(port ? ["sport", "=", `:${port}`] : []),
      ],
    },
    project: project(LINUX),
  },
};

/** The programs the readers name: what a consumer's `proc:spawn` permission holds. */
export const PROGRAMS = {
  macos: ["/bin/ps", "/usr/sbin/lsof", "/usr/bin/git", "/usr/bin/xcode-select"],
  linux: ["/usr/bin/ps", "/usr/bin/pwdx", "/usr/bin/ss", "/usr/bin/git"],
};

/**
 * The readers for a platform, as the desk names it, or `unsupported`.
 * @param {string | undefined} platform
 */
export function readersFor(platform) {
  if (platform === "macos") return READERS.macos;
  return platform === "linux" ? READERS.linux : "unsupported";
}
