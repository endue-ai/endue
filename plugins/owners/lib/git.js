// The project a folder is in, from git's own program: the nearest work tree at or above the folder.

/**
 * What the reader's `git rev-parse` answers in a folder, or null when the folder is in no work tree:
 * git's answer is then empty.
 * @param {string} text
 * @returns {import("./types.js").Project | null}
 */
export function parseProject(text) {
  const [root = "", folder = "", common = "", branch = ""] = text.split("\n");
  if (![root, folder, common].every((path) => path.startsWith("/"))) return null;
  // A linked worktree keeps its own folder inside the repository's.
  const linked = folder !== common;
  return {
    root,
    repository: repositoryOf(common) ?? (linked ? common : root),
    // Git says HEAD when no branch is checked out.
    branch: branch === "" || branch === "HEAD" ? null : branch,
    linked,
  };
}

/** The main work tree of a `.git` folder; a bare repository's or a submodule's folder has none. */
const repositoryOf = (/** @type {string} */ common) =>
  common.endsWith("/.git") ? common.slice(0, -"/.git".length) || "/" : null;

/**
 * Whether the developer tools are there: xcode-select names their folder.
 * @param {string} text
 */
export const parseTools = (text) => text.startsWith("/");
