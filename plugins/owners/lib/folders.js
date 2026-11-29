// Each process's working folder: lsof's on macOS, pwdx's on Linux. A process that is not in the
// answer is one whose folder could not be read.

/**
 * lsof's fields: `p` and the pid, then `n` and the folder.
 * @param {string} text
 * @returns {import("./types.js").Folder[]}
 */
export function parseLsofFolders(text) {
  /** @type {import("./types.js").Folder[]} */
  const folders = [];
  let pid = 0;
  for (const line of text.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    // Where lsof may not look it writes why in the folder's place.
    else if (line.startsWith("n")) folders.push({ pid, folder: absolute(line.slice(1)) });
  }
  return folders;
}

/**
 * pwdx's lines: the pid, a colon and the folder, or why it cannot be read.
 * @param {string} text
 * @returns {import("./types.js").Folder[]}
 */
export function parsePwdx(text) {
  return text.split("\n").flatMap((line) => {
    const [, pid, folder] = /^(\d+): (.*)$/.exec(line) ?? [];
    return pid === undefined ? [] : [{ pid: Number(pid), folder: absolute(folder ?? "") }];
  });
}

const absolute = (/** @type {string} */ folder) => (folder.startsWith("/") ? folder : null);
