// Running a docker command AI suggested: only docker's own subcommands on a short list, with only
// the flags the studio knows and folders of the person's own (suggested-flags.js), always shown in
// full and asked first, its output said where the suggestion stood.

import { errorText } from "./errors.js";
import { readFlags } from "./suggested-flags.js";
import { t } from "./words.js";

/** Subcommands AI may suggest, and those that change something (asked with a warning). */
const READS = new Set([
  "ps",
  "logs",
  "inspect",
  "top",
  "stats",
  "images",
  "version",
  "info",
  "port",
  "diff",
  "history",
  "search",
]);
const CHANGES = new Set([
  "start",
  "stop",
  "restart",
  "pause",
  "unpause",
  "kill",
  "rm",
  "rmi",
  "pull",
  "tag",
  "rename",
  "update",
  "run",
  "create",
  "exec",
  "cp",
  "build",
]);
const GROUPS = /** @type {Record<string, Set<string>>} */ ({
  container: new Set([
    "ls",
    "inspect",
    "logs",
    "start",
    "stop",
    "restart",
    "rm",
    "prune",
    "top",
    "stats",
    "update",
    "rename",
    "kill",
    "pause",
    "unpause",
    "port",
  ]),
  image: new Set(["ls", "inspect", "history", "pull", "rm", "prune", "tag", "push"]),
  volume: new Set(["ls", "inspect", "create", "rm", "prune"]),
  network: new Set(["ls", "inspect", "create", "rm", "prune", "connect", "disconnect"]),
  system: new Set(["df", "prune", "info"]),
  builder: new Set(["prune", "du"]),
  compose: new Set([
    "ps",
    "logs",
    "config",
    "up",
    "down",
    "start",
    "stop",
    "restart",
    "pull",
    "build",
    "ls",
  ]),
});
const DESTRUCTIVE = /^(rm|rmi|kill|prune|down)$/;
/** What reads and changes nothing, as a verb or a group's verb. */
const LOOKS = new Set([
  "ls",
  "inspect",
  "logs",
  "history",
  "df",
  "ps",
  "config",
  "top",
  "stats",
  "port",
  "info",
  "du",
]);

/** No suggestion names the Docker socket, whatever the flag. */
const SOCKET = /docker\.sock/;

/**
 * Whether AI's command may run, and how it reads: { ok, why, changes, destructive, line }. Only the
 * subcommands above, with the flags the studio knows (suggested-flags.js); anything else is still
 * the person's to copy and run.
 * @param {unknown} args
 */
export function checkSuggested(args) {
  const no = (/** @type {string} */ why, line = "", changes = false) => ({
    ok: false,
    why,
    changes,
    destructive: changes,
    line,
  });
  if (
    !Array.isArray(args) ||
    args.length === 0 ||
    !args.every((a) => typeof a === "string" && !a.includes("\0"))
  )
    return no(t("ai.notList"));
  const list = /** @type {string[]} */ (args[0] === "docker" ? args.slice(1) : args);
  const line = `docker ${list.join(" ")}`;
  const [first = "", second = ""] = list;
  const group = GROUPS[first] !== undefined;
  if (!group && !READS.has(first) && !CHANGES.has(first))
    return no(t("flags.notRun", { verb: `${first} ${second}` }), line);
  if (list.some((a) => SOCKET.test(a))) return no(t("ai.socket"), line, true);
  const { verb, why } = readFlags(list, group);
  const sub = group ? verb.slice(first.length + 1) : first;
  if (group && !GROUPS[first]?.has(sub))
    return no(t("flags.notRun", { verb: `${first} ${sub}` }), line);
  if (why) return no(t("ai.copyToRun", { why }), line, true);
  return {
    ok: true,
    why: "",
    changes: !READS.has(first) && !LOOKS.has(sub),
    destructive: DESTRUCTIVE.test(sub),
    line,
    args: list,
  };
}

/**
 * Ask, then run AI's command; resolves with what docker printed, or null when not run.
 * @param {import("./studio.js").App} app @param {string[]} args @param {string} title
 */
export async function runSuggested(app, args, title) {
  const check = checkSuggested(args);
  if (!check.ok || !check.args) {
    app.toast(check.why, "danger");
    return null;
  }
  const yes = await app.overlay.confirm({
    title: check.destructive ? t("ai.runDestructive") : t("ai.runThis"),
    text: t("ai.runText", { title }),
    ok: t("common.run"),
    danger: check.destructive,
    detail: Object.assign(document.createElement("pre"), {
      className: "cmd-line confirm-cmd",
      textContent: check.line,
    }),
  });
  if (!yes) return null;
  try {
    const { stdout, stderr } = await app.docker(check.args, { timeoutMs: 0 });
    for (const name of ["containers", "images", "volumes", "networks", "projects", "disk"])
      void app.engine.load(/** @type {any} */ (name));
    return (stdout || stderr || t("ai.done")).trim();
  } catch (error) {
    return t("ai.failed", { error: errorText(error) });
  }
}
