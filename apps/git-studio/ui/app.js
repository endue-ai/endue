// Git Studio without its DOM: the open repository, the snapshot the window draws, what is selected,
// and the actions the views call. Views subscribe and redraw from `get()`; nothing here touches the
// document, so the SDK's test host runs it with a scripted git.

import { findRoot, loadCommit, loadSnapshot } from "./repo.js";
import { createRunner } from "./run.js";
import { describe, failure, t } from "./words.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("./repo.js").Snapshot} Snapshot
 * @typedef {import("./repo.js").CommitDetail} CommitDetail
 * @typedef {"graph" | "diff" | "conflict" | "blame" | "history" | "origin"} Center
 * @typedef {import("@endue-ai/ui").ErrorPanel} ErrorPanel
 * @typedef {{ text: string, tone: "info" | "success" }} Notice
 * @typedef {{
 *   repo: string | null, snapshot: Snapshot | null, loading: boolean, error: unknown,
 *   selected: string | null, detail: CommitDetail | null, center: Center, busy: number,
 *   notice: Notice | null, trouble: ErrorPanel | null, recent: string[], query: string,
 *   scope: "all" | "current",
 *   sidebar: boolean, limit: number, [key: string]: unknown,
 * }} State
 * @typedef {{ recent?: string[], repo?: string | null, scope?: "all" | "current", sidebar?: boolean }} Kept
 */

/** The WIP row's id in the graph: the working copy's changes above HEAD. */
export const WIP = "~wip";
const RECENT_MAX = 12;
const PAGE = 400;

/**
 * @param {Pick<AppContext, "bridge" | "state">} ctx
 * @param {{ runner?: ReturnType<typeof createRunner> }} [options]
 */
export function createApp(ctx, options = {}) {
  const kept = /** @type {Kept} */ (ctx.state.get() ?? {});
  /** @type {State} */
  let state = {
    repo: null,
    snapshot: null,
    loading: false,
    error: null,
    selected: null,
    detail: null,
    center: "graph",
    busy: 0,
    notice: null,
    trouble: null,
    recent: kept.recent ?? [],
    query: "",
    searchMode: "text",
    deep: null,
    scope: kept.scope ?? "all",
    sidebar: kept.sidebar ?? true,
    limit: PAGE,
    lang: 0,
  };
  /** @type {Set<(state: State, previous: State) => void>} */
  const listeners = new Set();
  /** Asks whether a folder's own program settings may run; studio.js puts its dialog here. */
  /** @type {NonNullable<import("./run.js").RunnerOptions["trust"]>} */
  let trust = async () => false;
  const git =
    options.runner ??
    createRunner(ctx.bridge, {
      onBusy: (busy) => set({ busy }),
      trust: (cwd, programs) => trust(cwd, programs),
    });
  let loadSeq = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let noticeTimer;

  /** @param {Partial<State>} patch */
  function set(patch) {
    const previous = state;
    state = { ...state, ...patch };
    for (const listener of listeners) listener(state, previous);
  }

  const keep = () =>
    ctx.state.set({
      recent: state.recent,
      repo: state.repo,
      scope: state.scope,
      sidebar: state.sidebar,
    });

  /**
   * Say how the last thing went: a sentence on the status bar for a while, or a failure on the line
   * over it until it is put away or the next thing is said.
   * @param {string | ErrorPanel} said @param {Notice["tone"]} [tone]
   */
  function say(said, tone = "info") {
    if (noticeTimer !== undefined) clearTimeout(noticeTimer);
    if (typeof said !== "string") return set({ notice: null, trouble: said });
    set({ notice: { text: said, tone }, trouble: null });
    noticeTimer = setTimeout(() => set({ notice: null }), 4500);
  }

  /** Say why something failed; a run that was stopped on purpose is no failure. */
  function fail(/** @type {unknown} */ error, /** @type {string | undefined} */ title = undefined) {
    const stopped = /** @type {{ cancelled?: boolean }} */ (error)?.cancelled === true;
    say(stopped ? describe(error) : failure(title, error));
  }

  /** Open the repository a path is in; it goes to the front of the recent list. */
  async function open(/** @type {string} */ path) {
    set({ loading: true, error: null });
    try {
      const root = await findRoot(git, path);
      const recent = [root, ...state.recent.filter((r) => r !== root)].slice(0, RECENT_MAX);
      set({ repo: root, recent, selected: null, detail: null, center: "graph", limit: PAGE });
      keep();
      await refresh();
      return root;
    } catch (error) {
      // An open repository stays, with the failure on the status line; else the welcome page has it.
      if (state.repo) fail(error, t("welcome.failed"));
      set({ loading: false, error: state.repo ? state.error : error });
      throw error;
    }
  }

  /** Read the repository again; the selection stays when its commit is still there. */
  async function refresh() {
    const root = state.repo;
    if (!root) return;
    const seq = ++loadSeq;
    set({ loading: true });
    try {
      const snapshot = await loadSnapshot(git, root, { limit: state.limit, scope: state.scope });
      if (seq !== loadSeq) return;
      const dirty = hasChanges(snapshot);
      let selected = state.selected;
      if (selected === WIP && !dirty) selected = null;
      if (selected && selected !== WIP && !snapshot.commits.some((c) => c.sha === selected))
        selected = null;
      if (selected === null)
        selected = dirty ? WIP : (snapshot.status.oid ?? snapshot.commits[0]?.sha ?? null);
      set({ snapshot, loading: false, error: null, selected });
      if (selected && selected !== WIP && state.detail?.sha !== selected) await select(selected);
    } catch (error) {
      if (seq === loadSeq) set({ loading: false, error });
    }
  }

  /** Select a commit (or the WIP row) and load what the right panel shows of it. */
  async function select(/** @type {string | null} */ sha) {
    set({ selected: sha, detail: sha === state.detail?.sha ? state.detail : null });
    if (!sha || sha === WIP || !state.repo) return;
    try {
      const detail = await loadCommit(git, state.repo, sha);
      if (state.selected === sha) set({ detail });
    } catch (error) {
      fail(error);
    }
  }

  /** Load the next page of the graph. */
  async function more() {
    set({ limit: state.limit + PAGE });
    await refresh();
  }

  return {
    git,
    /** The desk's language changed: the views word themselves again. */
    relabel: () => set({ lang: Number(state.lang) + 1 }),
    /** @param {typeof trust} ask */
    trustWith(ask) {
      trust = ask;
    },
    get: () => state,
    set,
    say,
    fail,
    keep,
    open,
    refresh,
    select,
    more,
    /** @param {(state: State, previous: State) => void} listener */
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Run a change to the repository: busy while it runs, said when it fails, read again after. */
    async act(
      /** @type {string} */ label,
      /** @type {() => Promise<unknown>} */ work,
      { quiet = false, propagate = false } = {},
    ) {
      try {
        const result = await work();
        if (!quiet) say(label, "success");
        return result;
      } catch (error) {
        fail(error);
        if (propagate) throw error;
        return undefined;
      } finally {
        await refresh();
      }
    },
    /** The last repository, from the app's kept state. */
    restore: () => kept.repo ?? null,
  };
}

/** @typedef {ReturnType<typeof createApp>} App */

/** Whether the working copy has anything to commit or resolve. */
export function hasChanges(/** @type {Snapshot} */ snapshot) {
  const { staged, unstaged, conflicts } = snapshot.status;
  return staged.length + unstaged.length + conflicts.length > 0;
}
