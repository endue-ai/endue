// What the lists' cells say in words (AW-07): a container's status without its exit code (the
// Detail keeps it), a Compose project's status as counts, and its files from the home folder with
// the middle of a long path cut.

import { t } from "./words.js";

/** What an empty cell shows. */
export const NONE = "–";

/** Docker's "About a minute" after a verb reads in lower case. */
const lower = (/** @type {string} */ text) =>
  text.replace(/^(About|Less)\b/, (w) => w.toLowerCase());

/**
 * A container's status as a row reads it: "Exited 2 days ago" for "Exited (137) 2 days ago",
 * "Paused, up 2 minutes" for "Up 2 minutes (Paused)".
 */
export function statusWords(/** @type {string} */ status) {
  const paused = /^Up (.+) \(Paused\)$/.exec(status);
  if (paused) return `Paused, up ${lower(paused[1] ?? "")}`;
  const coded = /^(Exited|Restarting) \(-?\d+\) (.+)$/.exec(status);
  if (coded) return `${coded[1]} ${lower(coded[2] ?? "")}`;
  const up = /^Up (.+)$/.exec(status);
  if (up) return `Up ${lower(up[1] ?? "")}`;
  return status;
}

/** Compose's status as counts: "4 exited, 1 running" for "exited(4), running(1)". */
export function composeWords(/** @type {string} */ status) {
  const parts = [...status.matchAll(/([a-z]+)\((\d+)\)/g)].map(([, state, n]) => `${n} ${state}`);
  return parts.length > 0 ? parts.join(", ") : status;
}

/** A home folder: macOS's, Linux's, root's. */
const HOME = /^(\/Users\/[^/]+|\/home\/[^/]+|\/root)(?=\/|$)/;

/**
 * A path as a cell fits it: the home folder as ~, and when more than four folders deep, its first
 * folder, …, then its last folder and file.
 */
export function shortPath(/** @type {string} */ path) {
  const home = HOME.exec(path);
  const root = home ? "~" : "";
  const parts = (home ? path.slice(home[0].length) : path).split("/").filter(Boolean);
  const kept = parts.length > 4 ? [parts[0], "…", ...parts.slice(-2)] : parts;
  return `${root}/${kept.join("/")}`;
}

/** A project's files: the first short, then how many more; the title has every path whole. */
export function filesWords(/** @type {string[]} */ files) {
  const [first] = files;
  if (first === undefined) return { text: NONE, title: "" };
  const more = files.length - 1;
  const path = shortPath(first);
  return {
    text: more === 0 ? path : t("cell.moreFiles", { path, count: more }),
    title: files.join("\n"),
  };
}
