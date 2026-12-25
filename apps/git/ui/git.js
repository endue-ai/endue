// The Git app without its DOM: which repository is open, the status, log and diff views and the
// desk buffers they are, the app's commands (endue.git.*), endue.git.state for agents, and the
// desk's requests. It talks only to ctx.bridge, ctx.commands, ctx.state and a view, so the SDK's
// test host runs it with a recording view and a scripted git.

import { createActions } from "./actions.js";
import { readCommits, readStatus, repositoryAt, wireRepositoryTools } from "./agent.js";
import { findBranches, listBranches } from "./branches.js";
import { hints } from "./keys.js";
import { trustByPick } from "./own-settings.js";
import { openStudio } from "./pair.js";
import { diffArgs, parseDiff } from "./parse-diff.js";
import { layoutGraph } from "./parse-log.js";
import { emptyStatus } from "./parse-status.js";
import { createPick } from "./pick.js";
import { createRecent } from "./recent.js";
import { createRunner } from "./run.js";
import { DEFAULTS, loadSettings } from "./settings.js";
import { Said, statusOf } from "./words.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("./parse-status.js").StatusModel} StatusModel
 * @typedef {import("@endue-ai/ui").Status} Status
 * @typedef {import("./parse-status.js").Stash} Stash
 * @typedef {import("./parse-status.js").RecentCommit} RecentCommit
 * @typedef {import("./parse-log.js").Commit} Commit
 * @typedef {import("./parse-log.js").Row} Row
 * @typedef {import("./parse-diff.js").DiffFile} DiffFile
 * @typedef {import("./actions.js").Item} Item
 * @typedef {import("./actions.js").CommitEditor} CommitEditor
 * @typedef {import("./keys.js").ViewName} ViewName
 * @typedef {{ root: string, name: string }} Repo
 * @typedef {{ repo: Repo | null, branch: string | null, upstream: string | null, ahead: number, behind: number, oid: string | null }} Header
 * @typedef {{ repo: Repo | null, status: StatusModel, stashes: Stash[], recent: RecentCommit[] }} StatusView
 * @typedef {{ commits: Commit[], rows: Row[], more: boolean, all: boolean }} LogView
 * @typedef {{ staged?: boolean, path?: string, sha?: string }} DiffTarget
 * @typedef {{ title: string, files: DiffFile[], target: DiffTarget }} DiffView
 * @typedef {{
 *   header(header: Header): void,
 *   show(view: ViewName, hints: string): void,
 *   status(model: StatusView): void,
 *   log(model: LogView): void,
 *   diff(model: DiffView): void,
 *   commit(editor: CommitEditor | null): void,
 *   say(said: Status): void,
 *   busy(running: number): void,
 *   focus(): void,
 *   selection(): Item | undefined,
 * }} View
 */

/**
 * @param {Pick<AppContext, "bridge" | "commands" | "state" | "messages">} ctx
 * @param {View} view
 * @param {{ runner?: ReturnType<typeof createRunner>, cancelled?(message: string): Error }} [options]
 *   `cancelled` makes the error a cancelled command answers with (the SDK's CommandFailed).
 */
export function createGit({ bridge, commands, state, messages }, view, options = {}) {
  const { t } = messages;
  const runner =
    options.runner ??
    createRunner(bridge, {
      onBusy: (running) => view.busy(running),
      trust: (cwd, programs) => trustByPick(pick, t)(cwd, programs),
      reason: (cwd) => (cwd ? t("run.reasonIn", { folder: cwd }) : t("run.reason")),
    });
  let settings = DEFAULTS;
  /** @type {Repo | null} */
  let repo = null;
  /** @type {ViewName} */
  let current = "status";
  /** @type {StatusView} */
  let statusView = { repo: null, status: emptyStatus(), stashes: [], recent: [] };
  /** @type {LogView | null} */
  let logView = null;
  /** @type {Promise<void> | null} */
  let loadingMore = null;
  /** @type {DiffView | null} */
  let diffView = null;
  /** The view a diff was opened from. @type {"status" | "log"} */
  let diffFrom = "status";
  /** The desk buffer each extra view is, once opened. @type {Map<"log" | "diff", string>} */
  const buffers = new Map();
  let said = /** @type {Status} */ ("");

  const say = (/** @type {Status} */ words) => {
    if (words === said) return;
    said = words;
    view.say(words);
  };
  /** Something worked: the failure said `before` it goes, and a sentence may be said again. */
  const worked = (/** @type {Status} */ before) => {
    if (typeof said !== "string" && said !== before) return;
    if (typeof said !== "string") view.say("");
    said = "";
  };
  const opened = () => {
    if (!repo) throw new Said("noRepo", "No repository is open: run Git: status with a folder.");
    return repo;
  };
  /** @param {string[]} args @param {import("./run.js").RunOptions} [runOptions] */
  const git = (args, runOptions = {}) => runner.run(args, { cwd: opened().root, ...runOptions });

  const pick = createPick(commands);

  const show = (/** @type {ViewName} */ name) => {
    current = name;
    view.show(name, hints(name, t));
    view.focus();
    state.set({ root: repo?.root ?? null, view: name });
  };
  const header = () => {
    const { branch, upstream, ahead, behind, oid } = statusView.status.head;
    view.header({ repo, branch, upstream, ahead, behind, oid });
  };

  const refreshStatus = async () => {
    statusView = { repo, ...(await readStatus(git)) };
    header();
    view.status(statusView);
  };
  /** @param {{ all: boolean, skip: number }} what */
  const loadLog = async ({ all, skip }) => {
    const count = settings.logCount;
    const loaded = await readCommits(git, { count, all, skip });
    const commits = skip > 0 && logView ? [...logView.commits, ...loaded] : loaded;
    logView = { commits, rows: layoutGraph(commits), more: loaded.length === count, all };
    view.log(logView);
  };
  /** Each extra view is a desk buffer, so Mod+B and the buffer list reach it. */
  const buffer = async (/** @type {"log" | "diff"} */ key, /** @type {string} */ name) => {
    if (buffers.has(key)) {
      await commands.run("desk.buffers.update", { id: buffers.get(key), name }).catch(() => {});
      return;
    }
    const id = await commands.run("desk.buffers.open", { name }).catch(() => undefined);
    if (typeof id === "string") buffers.set(key, id);
  };

  /** @param {{ all?: boolean }} [args] */
  const showLog = async (args) => {
    const all = args?.all ?? logView?.all ?? false;
    await loadLog({ all, skip: 0 });
    await buffer("log", logName(all));
    show("log");
  };
  const more = async () => {
    if (loadingMore) return loadingMore;
    if (!logView?.more) return;
    loadingMore = loadLog({ all: logView.all, skip: logView.commits.length });
    try {
      await loadingMore;
    } finally {
      loadingMore = null;
    }
  };
  /** What `d` or Git: diff shows for a selection: the file's changes, a commit, or the staged set. */
  const targetOf = (/** @type {DiffTarget | undefined} */ args) => {
    if (args && (args.staged || args.path || args.sha)) return args;
    const item = view.selection();
    if (current === "log" && item?.kind !== "commit")
      throw new Said("selectCommit", "Select a commit");
    if (item?.kind === "file") {
      if (item.section === "untracked")
        throw new Said("untrackedNoDiff", "An untracked file has no diff: stage it.");
      return { path: item.path, staged: item.section === "staged" };
    }
    if (item?.kind === "commit") return { sha: item.sha };
    if (item?.kind === "section" && item.section === "staged") return { staged: true };
    return {};
  };

  const logName = (/** @type {boolean} */ all) =>
    t(all ? "buffer.logAll" : "buffer.log", { name: opened().name });
  const diffName = () => t("buffer.diff", { title: diffView?.title ?? "" });
  /** What a diff is of, in the person's words: the commit, or the staged or unstaged changes. */
  const diffTitle = (/** @type {DiffTarget} */ target) =>
    target.sha
      ? target.sha.slice(0, 7)
      : t(`target.${target.staged ? "staged" : "unstaged"}${target.path ? "Path" : ""}`, {
          path: target.path ?? "",
        });

  /** @param {DiffTarget} target */
  const loadDiff = async (target) => {
    const { stdout } = await git(diffArgs(target, settings.diffContext));
    diffView = { title: diffTitle(target), files: parseDiff(stdout), target };
    view.diff(diffView);
  };

  /** @param {DiffTarget} [args] */
  const showDiff = async (args) => {
    const from = current;
    await loadDiff(targetOf(args));
    await buffer("diff", diffName());
    if (from !== "diff") diffFrom = from === "log" ? "log" : "status";
    show("diff");
  };
  /** `q` in a diff: back to the log it came from while that log is open, else the status. */
  const back = () => show(diffFrom === "log" && logView ? "log" : "status");
  const refresh = async () => {
    opened();
    await refreshStatus();
    if (current === "log" && logView) await loadLog({ all: logView.all, skip: 0 });
    if (current === "diff" && diffView) await loadDiff(diffView.target);
  };

  const { remember, pickRepo, last } = createRecent(bridge, () => settings.recentMax, pick, t);

  /** Open the repository `path` is in, or one picked; show its status. @param {string} [path] */
  const open = async (path) => {
    const chosen = path ?? (await pickRepo());
    if (chosen === undefined) return null;
    repo = await repositoryAt(runner.run, chosen);
    const { root } = repo;
    logView = null;
    diffView = null;
    await remember(root);
    await refreshStatus();
    show("status");
    return root;
  };

  const actions = createActions({
    git,
    t,
    cancel: () => runner.cancel(),
    status: () => statusView.status,
    root: () => opened().root,
    diff: () => diffView,
    invoke: (id, args) => commands.run(id, args),
    settings: () => settings,
    selection: () => view.selection(),
    refresh,
    say,
    pick,
    editor: (model) => {
      view.commit(model);
      show(model ? "commit" : "status");
    },
    openFile: async (path) => {
      await commands.run("desk.files.open", { path: `${opened().root}/${path}` });
    },
    cancelled:
      options.cancelled ?? ((message) => Object.assign(new Error(message), { code: "cancelled" })),
  });

  /**
   * Answer a command or a request, after the start (its repository open). A failure goes to the
   * status line and ends the request, and the desk shows its words in a notice of its own; a success
   * clears the line.
   * @param {string} name
   * @param {(args: any, invocation?: import("@endue-ai/app-sdk").Invocation) => unknown} handler
   */
  const answer = (name, handler) =>
    commands.on(name, async (args, invocation) => {
      await ready;
      const before = said;
      try {
        const result = await handler(args ?? {}, invocation);
        if (name !== "endue.git.commit") worked(before);
        return result;
      } catch (error) {
        if (!codeOf(error)) say(statusOf(error, t));
        throw error;
      }
    });

  answer("endue.git.status", async ({ path }, invocation) => {
    if (typeof path === "string" && path !== "") return open(path);
    if (invocation?.caller.startsWith("agent:"))
      throw new Said("giveFolder", "Give the repository folder as path.");
    if (!repo) return open();
    await refreshStatus();
    show("status");
    return repo.root;
  });
  answer("endue.git.refresh", refresh);
  wireRepositoryTools({
    answer,
    git,
    t,
    run: runner.run,
    opened,
    refresh,
    pick,
    cancelled:
      options.cancelled ?? ((message) => Object.assign(new Error(message), { code: "cancelled" })),
  });
  answer("endue.git.log", showLog);
  answer("endue.git.diff", showDiff);
  answer("endue.git.stage", actions.stage);
  answer("endue.git.unstage", actions.unstage);
  answer("endue.git.discard", actions.discard);
  answer("endue.git.discard-files", actions.discardFiles);
  answer("endue.git.restore-files", actions.restoreFiles);
  answer("endue.git.discard-patch", actions.discardPatch);
  answer("endue.git.restore-patch", actions.restorePatch);
  answer("endue.git.commit", actions.commit);
  answer("endue.git.fetch", actions.fetch);
  answer("endue.git.pull", actions.pull);
  answer("endue.git.push", actions.push);
  answer("endue.git.checkout", actions.checkout);
  answer("endue.git.visit", actions.visit);
  answer("endue.git.cancel", () => actions.cancel());

  // The hint line, and the names of the buffers, follow a change of the desk's language; the view
  // draws its own rows again.
  messages.onChange(() => {
    view.show(current, hints(current, t));
    if (buffers.has("log") && logView) void buffer("log", logName(logView.all));
    if (diffView) {
      diffView = { ...diffView, title: diffTitle(diffView.target) };
      view.diff(diffView);
      if (buffers.has("diff")) void buffer("diff", diffName());
    }
  });

  /** Which of this app's views a desk buffer id names. */
  const viewOf = (/** @type {unknown} */ args) => {
    const id = /** @type {{ buffer?: string } | undefined} */ (args)?.buffer;
    return [...buffers].find(([, value]) => value === id)?.[0];
  };
  // The desk shows one of this app's buffers, or tells it one was closed.
  commands.on("desk.buffers.show", (args) => show(viewOf(args) ?? "status"));
  commands.on("desk.buffers.closed", (args) => {
    const key = viewOf(args);
    if (!key) return;
    buffers.delete(key);
    if (key === "log") logView = null;
    else diffView = null;
    if (current === key) show("status");
  });

  /** The view's single keys and buttons: a failure is said, never thrown at the DOM. */
  const guard =
    (/** @type {(...args: any[]) => unknown} */ fn) =>
    async (/** @type {unknown[]} */ ...args) => {
      const before = said;
      try {
        await fn(...args);
        worked(before);
      } catch (error) {
        if (codeOf(error) === "cancelled") return;
        say(statusOf(error, t));
      }
    };
  const ready = (async () => {
    // A reload hands back what the surface had (read before show() saves it anew); a start of the
    // desk, which keeps no surface state, opens the repository opened last.
    const saved = /** @type {{ root?: string | null, view?: ViewName } | undefined} */ (
      state.get()
    );
    settings = await loadSettings(bridge);
    const root = saved ? saved.root : await last();
    if (root) {
      await guard(open)(root);
      if (repo && saved?.view === "log") await guard(showLog)();
    }
    if (repo) return;
    header();
    view.status(statusView);
    show("status");
  })();
  // The palette's Branches group, for the repository a reload brought back too. Asking is not an
  // operation: the status line neither says nor clears anything.
  commands.on("endue.git.branches", async (args, invocation) => {
    await ready;
    const query = /** @type {{ query?: unknown }} */ (args ?? {}).query;
    if (invocation?.caller.startsWith("agent:") || typeof query !== "string")
      return (await listBranches(git)).slice(0, 500);
    return findBranches(args, repo, () => listBranches(git), statusView.status.head.branch, t);
  });

  /** Every action guarded, for the view's keys. */
  const guarded =
    /** @type {{ [K in keyof typeof actions]: (...args: unknown[]) => Promise<void> }} */ (
      Object.fromEntries(Object.entries(actions).map(([name, fn]) => [name, guard(fn)]))
    );

  return {
    ready,
    ...guarded,
    open: guard(open),
    refresh: guard(refresh),
    status: () => show("status"),
    back,
    log: guard(showLog),
    toggleAll: guard(() => showLog({ all: !(logView?.all ?? false) })),
    more: guard(more),
    diff: guard(showDiff),
    openStudio: guard(() => openStudio(commands)),
  };
}

/** The bridge or command code an error carries, if any. */
const codeOf = (/** @type {unknown} */ error) => /** @type {{ code?: string }} */ (error)?.code;
