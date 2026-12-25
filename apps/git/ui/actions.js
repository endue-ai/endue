// What the Git surface does to a repository: stage, unstage, discard, commit, fetch, pull, push and
// switch branches; a hunk or chosen lines go to hunks.js. Every action runs git without a shell with `--` before any path, confirms what
// cannot be undone through the desk's pick, and ends with a refresh. No DOM: the view and the
// controller hand in what it needs, so the SDK's test host runs it against a scripted git.

import { listBranches } from "./branches.js";
import { createDiscard } from "./discard.js";
import { createHunkActions, isPart } from "./hunks.js";
import { word } from "./run.js";
import { Said, statusOf } from "./words.js";

/**
 * @typedef {import("./parse-status.js").StatusModel} StatusModel
 * @typedef {import("./settings.js").Settings} Settings
 * @typedef {import("./run.js").RunOptions} RunOptions
 * @typedef {import("./run.js").Outcome} Outcome
 * @typedef {{ kind: "file", section: "staged" | "unstaged" | "untracked" | "conflicts", path: string }
 *   | { kind: "section", section: string }
 *   | { kind: "commit", sha: string }
 *   | { kind: "stash", ref: string }
 *   | { kind: "hunk", path: string, index: number }
 *   | { kind: "line", path: string, index: number, line: number }
 *   | { kind: "lines", path: string, index: number, from: number, to: number }} Item
 * @typedef {{ amend: boolean, signOff: boolean, staged: number, message: string }} CommitEditor
 * @typedef {{ id: string, label: string, detail?: string }} PickItem
 * @typedef {{
 *   git(args: string[], options?: RunOptions): Promise<Outcome>,
 *   cancel(): void,
 *   status(): StatusModel,
 *   root(): string,
 *   diff(): import("./git.js").DiffView | null,
 *   invoke(id: string, args: unknown): Promise<unknown>,
 *   settings(): Settings,
 *   selection(): Item | undefined,
 *   refresh(): Promise<void>,
 *   say(said: import("@endue-ai/ui").Status): void,
 *   pick(title: string, items: PickItem[], free?: boolean, placeholder?: string): Promise<string | undefined>,
 *   editor(model: CommitEditor | null): void,
 *   openFile(path: string): Promise<void>,
 *   cancelled(message: string): Error,
 *   t: import("./words.js").Say,
 * }} Deps
 */

/** @param {Deps} deps */
export function createActions(deps) {
  const { git, say, refresh, t } = deps;

  /** The file an action works on: the one named, else the selection. */
  const fileOf = (
    /** @type {{ path?: string } | undefined} */ args,
    /** @type {"stage" | "unstage" | "discard"} */ what,
  ) => {
    if (args?.path) return { kind: "file", path: args.path, section: "unstaged" };
    const item = deps.selection();
    if (item?.kind === "file" || item?.kind === "section") return item;
    throw new Said(`select.${what}`, `Select a file to ${what}.`);
  };

  /** Paths are passed after `--`; one that starts with a dash would otherwise be an option. */
  const paths = (/** @type {string[]} */ list) => {
    for (const path of list) if (path === "") throw new Said("pathEmpty", "A path is empty.");
    return ["--", ...list];
  };

  /**
   * Ask before something that cannot be undone; `confirm: false` in the settings skips the ask.
   * Keeping things as they are is the first row, the one the palette selects, so Enter keeps them.
   */
  const confirm = async (/** @type {string} */ question, /** @type {string} */ yes) => {
    if (!deps.settings().confirm) return true;
    const answer = await deps.pick(question, [
      { id: "no", label: t("confirm.keep") },
      { id: "yes", label: yes },
    ]);
    return answer === "yes";
  };

  const done = async (/** @type {string} */ words) => {
    await refresh();
    say(words);
  };

  const hunks = createHunkActions({ ...deps, confirm, done });
  const discardWork = createDiscard({
    ...deps,
    confirm,
    done: async (words) => {
      await refresh().catch(() => {});
      say(words);
    },
  });
  /** The hunk or lines under the cursor, when an action without a path names part of a file. */
  const partOf = (/** @type {{ path?: string, all?: boolean } | undefined} */ args) => {
    const item = args?.path || args?.all ? undefined : deps.selection();
    return isPart(item) ? item : undefined;
  };

  /** @param {{ path?: string, all?: boolean, patch?: string }} [args] */
  const stage = async (args) => {
    if (args?.patch !== undefined) return hunks.applyIndex(args.patch, false);
    const part = partOf(args);
    if (part) return hunks.stage(part);
    if (args?.all) {
      await git(["add", "-A"]);
      return done(t("done.stagedAll"));
    }
    const target = fileOf(args, "stage");
    if (target.kind === "section") {
      if (target.section === "untracked") await git(["add", ...paths(deps.status().untracked)]);
      else if (target.section === "unstaged") await git(["add", "-u"]);
      else if (target.section === "conflicts")
        await git(["add", ...paths(deps.status().conflicts.map((c) => c.path))]);
      else return;
      return done(t(`done.staged.${target.section}`));
    }
    await git(["add", "-A", ...paths([target.path])]);
    await done(t("done.staged", { path: target.path }));
  };

  /** Without a commit yet there is no HEAD to restore from, so the index entry is removed instead. */
  const unstageArgs = (/** @type {string[]} */ list) =>
    deps.status().head.oid === null
      ? ["rm", "--cached", "-q", "-r", ...paths(list.length > 0 ? list : ["."])]
      : ["restore", "--staged", ...paths(list.length > 0 ? list : ["."])];

  /** @param {{ path?: string, all?: boolean, patch?: string }} [args] */
  const unstage = async (args) => {
    if (args?.patch !== undefined) return hunks.applyIndex(args.patch, true);
    const part = partOf(args);
    if (part) return hunks.unstage(part);
    if (args?.all) {
      await git(unstageArgs([]));
      return done(t("done.unstagedAll"));
    }
    const target = fileOf(args, "unstage");
    if (target.kind === "section") {
      if (target.section !== "staged") return;
      await git(unstageArgs([]));
      return done(t("done.unstagedAll"));
    }
    await git(unstageArgs([target.path]));
    await done(t("done.unstaged", { path: target.path }));
  };

  /** @param {{ path?: string }} [args] */
  const discard = async (args) => {
    const part = partOf(args);
    if (part) return hunks.discard(part);
    const target = fileOf(args, "discard");
    const all = target.kind === "section";
    if (all && target.section !== "untracked" && target.section !== "unstaged") return;
    const path = target.kind === "file" ? target.path : ".";
    const listed = deps.status().untracked;
    const untracked = all ? target.section === "untracked" : listed.includes(path);
    return deps
      .invoke("endue.git.discard-files", { root: deps.root(), path, all, untracked })
      .catch((error) => {
        if (/** @type {{ code?: string }} */ (error)?.code === "cancelled") return undefined;
        throw error;
      });
  };

  /** @type {{ resolve(sha: string): void, reject(error: Error): void } | null} */
  let editing = null;

  /**
   * `git commit -m`. Without a message the editor opens and the command waits for it: Mod+Enter
   * commits, Escape answers `cancelled`.
   * @param {{ message?: string, amend?: boolean, signOff?: boolean }} [args]
   * @returns {Promise<string>} The new commit's short sha.
   */
  const commit = async (args = {}) => {
    const amend = args.amend === true;
    const status = deps.status();
    if (!amend && status.staged.length === 0)
      throw new Said("nothingStaged", "Nothing is staged to commit.");
    if (args.message !== undefined) return write(args.message, amend, args.signOff);
    let message = "";
    if (amend) message = (await git(["log", "-1", "--format=%B"])).stdout.replace(/\n+$/, "\n");
    if (editing) editing.reject(deps.cancelled("Replaced by a new commit."));
    deps.editor({ amend, signOff: deps.settings().signOff, staged: status.staged.length, message });
    return new Promise((resolve, reject) => {
      editing = { resolve, reject };
    });
  };

  /**
   * @param {string} message
   * @param {boolean} amend
   * @param {boolean | undefined} signOff
   */
  const write = async (message, amend, signOff) => {
    const text = message.replace(/\r\n/g, "\n").trim();
    if (text === "") throw new Said("messageEmpty", "The commit message is empty.");
    const sign = signOff ?? deps.settings().signOff;
    await git([
      "commit",
      "-q",
      "--cleanup=strip",
      ...(amend ? ["--amend"] : []),
      ...(sign ? ["--signoff"] : []),
      "-m",
      `${text}\n`,
    ]);
    const sha = (await git(["rev-parse", "--short", "HEAD"])).stdout.trim();
    await done(t(amend ? "done.amended" : "done.committed", { sha }));
    return sha;
  };

  /** The editor's Mod+Enter. @param {string} message @param {{ amend: boolean, signOff: boolean }} options */
  const submitCommit = async (message, options) => {
    const pending = editing;
    try {
      const sha = await write(message, options.amend, options.signOff);
      editing = null;
      deps.editor(null);
      pending?.resolve(sha);
    } catch (error) {
      // The editor stays open with the message; the status line says why.
      say(statusOf(error, t));
    }
  };

  /** The editor's Escape. */
  const cancelCommit = () => {
    const pending = editing;
    editing = null;
    deps.editor(null);
    pending?.reject(deps.cancelled("The commit was cancelled."));
  };

  /** @param {{ remote?: string }} [args] */
  const fetch = async (args) => {
    say(t("busy.fetching"));
    const remote = args?.remote ? [word(args.remote, "remote")] : [];
    await git(["fetch", "--prune", ...remote], { timeoutMs: 0 });
    await done(t("done.fetched"));
  };

  const pull = async () => {
    say(t("busy.pulling"));
    await git(["pull", deps.settings().pullRebase ? "--rebase" : "--ff-only"], { timeoutMs: 0 });
    await done(t("done.pulled"));
  };

  /** @param {{ remote?: string, force?: boolean }} [args] */
  const push = async (args) => {
    const { upstream, branch } = deps.status().head;
    if (branch === null)
      throw new Said("detachedPush", "HEAD is detached: switch to a branch before pushing.");
    if (
      args?.force &&
      !(await confirm(t("confirm.forcePush", { branch }), t("confirm.forcePushYes")))
    )
      return;
    const force = args?.force ? ["--force-with-lease"] : [];
    say(t("busy.pushing"));
    if (upstream === null) {
      const remote = args?.remote ?? (await pickRemote());
      if (remote === undefined) return;
      await git(["push", "-u", ...force, word(remote, "remote"), "HEAD"], { timeoutMs: 0 });
      return done(t("done.pushedNew", { branch, remote }));
    }
    await git(["push", ...force, ...(args?.remote ? [word(args.remote, "remote")] : [])], {
      timeoutMs: 0,
    });
    await done(t("done.pushed", { branch }));
  };

  const remotes = async () =>
    (await git(["remote"])).stdout.split("\n").filter((line) => line !== "");

  const pickRemote = async () => {
    const all = await remotes();
    if (all.length === 0) throw new Said("noRemote", "The repository has no remote.");
    if (all.length === 1) return all[0];
    return deps.pick(
      t("pick.remote"),
      all.map((remote) => ({ id: remote, label: remote })),
    );
  };

  /**
   * `git switch`: an existing branch, a remote branch to track, or a new branch from the typed name.
   * @param {{ ref?: string }} [args]
   */
  const checkout = async (args) => {
    const known = await listBranches(git);
    const ref =
      args?.ref ??
      (await deps.pick(
        t("pick.branch"),
        known.map((b) => ({ id: b.name, label: b.name, detail: b.detail })),
        true,
        t("pick.branchExample"),
      ));
    if (ref === undefined) return;
    const found = known.find((b) => b.name === ref);
    if (!found) {
      await git(["check-ref-format", "--branch", word(ref, "branch")]);
      await git(["switch", "-q", "-c", ref]);
      return done(t("done.created", { ref }));
    }
    const named = word(ref, "branch");
    await git(found.remote ? ["switch", "-q", "--track", named] : ["switch", "-q", named]);
    await done(t("done.switched", { ref }));
  };

  /** Open the selected file (or the one named) in the app the desk's files policy picks. */
  const visit = async (/** @type {{ path?: string }} */ args) => {
    const item = args?.path ? { path: args.path } : deps.selection();
    if (!item || !("path" in item)) throw new Said("selectOpen", "Select a file to open.");
    await deps.openFile(item.path);
  };

  return {
    stage,
    stageAll: () => stage({ all: true }),
    unstage,
    unstageAll: () => unstage({ all: true }),
    discard,
    ...discardWork,
    discardPatch: hunks.discardPatch,
    restorePatch: hunks.restorePatch,
    commit,
    amend: () => commit({ amend: true }),
    submitCommit,
    cancelCommit,
    fetch,
    pull,
    push,
    checkout,
    visit,
    cancel: () => {
      deps.cancel();
      say(t("done.cancelled"));
    },
  };
}
