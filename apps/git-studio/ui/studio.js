// The window put together: the controller (app.js), the views, and what their buttons, menus and
// keys do (actions*.js, menus.js). Operations that change the repository go through app.act, so
// each one is said on the status bar and the window reads the repository again after it.

import { confirmDialog } from "@endue-ai/ui";
import { createActions } from "./actions.js";
import { createHistoryActions } from "./actions-history.js";
import { createApp, WIP } from "./app.js";
import { createBanner } from "./banner.js";
import { createCenter } from "./center.js";
import { fill, h } from "./dom.js";
import { createMenus } from "./menus.js";
import { menu } from "./overlay.js";
import { shown } from "./own-settings.js";
import { openGit } from "./pair.js";
import { createStatusbar, createToolbar, createTrouble, welcome } from "./view-chrome.js";
import { createDetail } from "./view-detail.js";
import { createDiffView } from "./view-diff.js";
import { createGraphView } from "./view-graph.js";
import { createOriginView } from "./view-origin.js";
import { createSidebar } from "./view-sidebar.js";
import { createWip } from "./view-wip.js";
import { t, useMessages } from "./words.js";

/**
 * @typedef {Pick<import("@endue-ai/app-sdk").AppContext, "bridge" | "state" | "messages"> &
 *   Partial<Pick<import("@endue-ai/app-sdk").AppContext, "commands">>} Ctx
 * @param {Ctx} ctx
 * @param {Document} doc
 */
export function createStudio(ctx, doc) {
  useMessages(ctx.messages);
  const app = createApp(ctx);
  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const shell = $("studio");
  const layer = $("layer");
  const detailPage = $("detail");
  const wipPage = $("wip");
  app.trustWith((cwd, programs) =>
    confirmDialog({
      title: t("trust.title"),
      body: [
        t("trust.body", { cwd }),
        h("ul", null, ...programs.map((s) => h("li", null, h("code", null, shown(s))))),
      ],
      action: t("trust.confirm"),
      cancel: t("trust.cancel"),
    }),
  );
  const actions = createActions(app);
  const history = createHistoryActions(app);
  const snap = () => app.get().snapshot;
  const copy = (/** @type {string} */ text) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    app.say(t("done.copied"));
  };
  /** Late-bound features (the conflict tool, history and blame, AI) fill these in. */
  const extra = {
    explain: (/** @type {string} */ _sha) => app.say(t("ai.unavailable")),
    history: (/** @type {string} */ _path) => {},
    blame: (/** @type {string} */ _path) => {},
    resolve: (/** @type {string} */ _path) => {},
    writeMessage: async () => /** @type {string | null} */ (null),
    /** @type {(sha: string) => HTMLElement | null} */
    aiCard: () => null,
    /** @type {((file: import("./conflict.js").ConflictFile, chunk: import("./conflict.js").ConflictChunk) => Promise<string[] | null>) | null} */
    resolveWithAi: null,
    describeBranch: async () => {},
  };
  const menus = createMenus(app, layer, actions, history, {
    copy,
    explain: (sha) => extra.explain(sha),
    openRepo: (path) => void openRepo(path),
    history: (path) => extra.history(path),
  });

  const pair = openGit(ctx.commands, app);
  const toolbar = createToolbar(app, $("toolbar"), {
    onTool: (action, event) => void tool(action, event),
    onPair: pair,
    onOpen: (path) => void openRepo(path),
    onSearch: (query, mode) =>
      app.set({ query, searchMode: mode, deep: mode === "text" ? null : app.get().deep }),
    onJump: (step) => {
      const where = graph.jump(step);
      if (where) toolbar.setCount(t("search.position", where));
    },
  });
  createTrouble(app, $("notice"));
  createStatusbar(app, $("statusbar"));
  createBanner(app, $("banner"), {
    onProceed: (how) => void history.proceed(how),
    onResolve: (path) => extra.resolve(path),
  });
  createSidebar(app, $("sidebar"), {
    onReveal: (sha) => {
      void app.select(sha);
      graph.reveal(sha);
    },
    onCheckout: (ref) => void actions.checkout(ref),
    onStash: (stash) => {
      void app.select(stash.parents[0] ?? null);
      if (stash.parents[0]) graph.reveal(stash.parents[0]);
    },
    onMenu: (event, entry) => menus.sideMenu(event, entry),
    onDropRef: (dragged, target, event) => menus.dropMenu(event, dragged, target.name),
  });
  const graph = createGraphView(app, $("graph-host"), {
    onMenu: (event, item) => menus.commitMenu(event, item),
    onOpen: (item) => {
      if (item.sha === WIP) return;
      const branch = snap()?.refs.find(
        (r) => r.kind === "head" && r.sha === item.sha && !r.current,
      );
      if (branch) void actions.checkout(branch);
    },
    onDropRef: (dragged, item, event) => {
      const here = snap()?.refs.find((r) => r.kind === "head" && r.sha === item.sha);
      menus.dropMenu(event, dragged, here?.name ?? item.sha);
    },
  });
  const center = createCenter(app, $("graph-host"), $("view-host"));
  const origin = createOriginView(app, ctx.bridge, center.page("origin"), layer);
  const diff = createDiffView(app, center.page("diff"), {
    onBack: () => center.back(),
    onPatch: (patch, op, what) => actions.patch(patch, op, what),
    onFile: async (op, target) => {
      const file = { path: target.path, change: target.untracked ? "?" : "M" };
      if (op === "stage") await actions.stage([target.path]);
      else if (op === "unstage") await actions.unstage([target.path]);
      else await actions.discard([file]);
      const s = snap()?.status;
      const still = op === "stage" ? s?.staged : s?.unstaged;
      if (still?.some((f) => f.path === target.path))
        void diff.show({
          ...target,
          kind: op === "stage" ? "staged" : "unstaged",
          untracked: false,
        });
      else center.back();
    },
    onHistory: (path) => extra.history(path),
    onBlame: (path) => extra.blame(path),
  });

  /** Open the diff of a working copy file; prev and next walk every changed file. */
  function openWipDiff(/** @type {import("./view-wip.js").WipFile} */ item) {
    const s = snap()?.status;
    if (!s) return;
    /** @param {import("./parse-status.js").FileChange} f @param {boolean} staged */
    const targetOf = (f, staged) => ({
      kind: /** @type {"staged" | "unstaged"} */ (staged ? "staged" : "unstaged"),
      path: f.path,
      ...(staged && f.origPath ? { origPath: f.origPath } : {}),
      untracked: f.change === "?",
    });
    const list = [
      ...s.unstaged.map((f) => targetOf(f, false)),
      ...s.staged.map((f) => targetOf(f, true)),
    ];
    center.show("diff");
    void diff.show(targetOf(item.file, item.staged), list);
  }

  const detail = createDetail(app, detailPage, {
    onCopy: copy,
    aiCard: (sha) => extra.aiCard(sha),
    onFile: (file, commit) => {
      /** @param {import("./parse.js").ChangedFile} f */
      const targetOf = (f) => ({
        kind: /** @type {"commit"} */ ("commit"),
        path: f.path,
        ...(f.origPath ? { origPath: f.origPath } : {}),
        sha: commit.sha,
        parent: commit.parents[0] ?? null,
      });
      center.show("diff");
      void diff.show(targetOf(file), commit.files.map(targetOf));
    },
    onAction: (action, commit) => {
      if (action === "explain") extra.explain(commit.sha);
      else if (action === "cherry-pick") void history.cherryPick(commit);
      else if (action === "revert") void history.revert(commit);
      else {
        const row = doc.querySelector(`.graph-row[data-sha="${commit.sha}"]`);
        const box = (row ?? detailPage).getBoundingClientRect();
        const item = graph.items().find((i) => i.sha === commit.sha);
        if (item)
          menus.commitMenu(
            /** @type {MouseEvent} */ ({ clientX: box.left + 200, clientY: box.top + 20 }),
            item,
          );
      }
    },
  });
  const wip = createWip(app, wipPage, {
    onStage: (paths) => void actions.stage(paths),
    onUnstage: (paths) => void actions.unstage(paths),
    onDiscard: (files) => void actions.discard(files),
    onFile: (item) => openWipDiff(item),
    onResolve: (path) => extra.resolve(path),
    onCommit: (draft) => actions.commit(draft),
    onAmend: (on) => actions.amendMessage(on),
    onAi: () => extra.writeMessage(),
    onStash: () => void actions.stash(),
    onMenu: (event) => menus.wipMenu(event),
  });

  /** @param {import("./view-chrome.js").ToolAction} action @param {MouseEvent} [event] */
  async function tool(action, event) {
    switch (action) {
      case "refresh":
        return app.refresh();
      case "origin":
        if (app.get().center === "origin") {
          center.back();
          toolbar.focusOrigin();
        } else {
          center.show("origin");
          origin.focus();
        }
        return;
      case "sidebar":
        app.set({ sidebar: !app.get().sidebar });
        return app.keep();
      case "repo":
        return app.set({ repo: null, snapshot: null, center: "graph" });
      case "branch":
        return branchPicker(event);
      case "search":
        return toolbar.focusSearch();
      case "undo":
        return history.undo();
      case "redo":
        return history.redo();
      case "fetch":
        return actions.fetch();
      case "pull":
        return actions.pull();
      case "push":
        return actions.push();
      case "new-branch": {
        const selected = app.get().selected;
        return history.createBranch(selected && selected !== WIP ? selected : null);
      }
      case "stash":
        return actions.stash();
      case "pop":
        return actions.pop();
      case "ai":
        return aiMenu(event);
      default:
        app.say(t("tool.unavailable", { action }));
    }
  }

  /** The toolbar's branch button: switch to a local branch, or make a new one. */
  function branchPicker(/** @type {MouseEvent | undefined} */ event) {
    const s = snap();
    if (!s) return;
    const box = /** @type {HTMLElement} */ (
      event?.currentTarget ?? $("toolbar")
    ).getBoundingClientRect();
    const heads = s.refs.filter((r) => r.kind === "head").sort((a, b) => b.date - a.date);
    menu(layer, { x: box.left, y: box.bottom + 4 }, [
      ...heads.slice(0, 14).map((ref) => ({
        label: ref.name,
        icon: /** @type {const} */ (ref.current ? "check" : "branch"),
        hint: ref.ahead || ref.behind ? `↑${ref.ahead} ↓${ref.behind}` : undefined,
        disabled: ref.current,
        run: () => void actions.checkout(ref),
      })),
      "-",
      { label: t("menu.newBranch"), icon: "plus", run: () => void history.createBranch(null) },
    ]);
  }

  /** The toolbar's AI button: what it can write or explain now. */
  function aiMenu(/** @type {MouseEvent | undefined} */ event) {
    const box = /** @type {HTMLElement} */ (
      event?.currentTarget ?? $("toolbar")
    ).getBoundingClientRect();
    const selected = app.get().selected;
    menu(layer, { x: box.right - 260, y: box.bottom + 4 }, [
      {
        label: t("ai.writeMessage"),
        icon: "sparkle",
        disabled: !snap()?.status.staged.length,
        run: () => {
          void app.select(WIP);
          void extra.writeMessage().then((message) => message && wip.setMessage(message));
        },
      },
      {
        label: t("ai.explainSelected"),
        icon: "sparkle",
        disabled: !selected || selected === WIP,
        run: () => extra.explain(selected ?? ""),
      },
      {
        label: t("ai.describeBranch"),
        icon: "sparkle",
        disabled: !snap()?.status.branch,
        run: () => void extra.describeBranch(),
      },
    ]);
  }

  async function openRepo(/** @type {string} */ path) {
    await app.open(path).catch(() => {});
  }

  function layout() {
    const { repo, sidebar: side, center } = app.get();
    shell.classList.toggle("in-origin", center === "origin");
    shell.classList.toggle("no-repo", !repo);
    shell.classList.toggle("no-sidebar", !side);
    if (!repo) {
      const typed = $("welcome").querySelector("input")?.value;
      fill(
        $("welcome"),
        welcome(app, (path) => void openRepo(path), pair),
      );
      const field = $("welcome").querySelector("input");
      if (typed && field) field.value = typed;
    }
  }
  /** The page's own labels: the sidebar and the panel are named in the person's language. */
  function labels() {
    $("sidebar").setAttribute("aria-label", t("page.sidebar"));
    detailPage.parentElement?.setAttribute("aria-label", t("page.details"));
    doc.documentElement.lang = ctx.messages.language();
  }
  function panel() {
    const wip = app.get().selected === WIP;
    wipPage.hidden = !wip;
    detailPage.hidden = wip;
  }
  app.subscribe((state, previous) => {
    if (
      state.repo !== previous.repo ||
      state.sidebar !== previous.sidebar ||
      state.center !== previous.center ||
      state.error !== previous.error ||
      state.lang !== previous.lang
    )
      layout();
    if (state.lang !== previous.lang) labels();
    if (state.selected !== previous.selected) {
      panel();
      if (state.selected !== WIP) detail.draw();
    }
  });
  layout();
  panel();
  labels();
  ctx.messages.onChange(() => app.relabel());

  doc.addEventListener("keydown", (event) => {
    const target = /** @type {HTMLElement} */ (event.target);
    const typing = target.closest("input, textarea, select, [contenteditable]");
    const mod = event.metaKey || event.ctrlKey;
    if (app.get().center === "origin") {
      if (event.key === "Escape" && !event.defaultPrevented) void tool("origin");
      return;
    }
    if (event.key === "/" && !typing) {
      event.preventDefault();
      toolbar.focusSearch();
    } else if (event.key === "Escape" && !typing && app.get().center !== "graph") {
      center.back();
      graph.focus();
    } else if (event.key === "Escape" && typing && target.classList.contains("tool-search")) {
      toolbar.setSearch("");
      app.set({ query: "" });
      graph.focus();
    } else if (mod && event.key.toLowerCase() === "z" && !typing && app.get().repo) {
      event.preventDefault();
      void (event.shiftKey ? history.redo() : history.undo());
    }
  });

  ctx.commands?.on(
    "endue.git-studio.open",
    async (/** @type {{ path?: string } | undefined} */ args) => {
      const path = args?.path ?? app.restore();
      if (!path) return { opened: null };
      return { opened: await app.open(path) };
    },
  );

  const last = app.restore();
  if (last) void openRepo(last);
  return { app, graph, actions, history, center, diff, extra, toolbar, detail, wip };
}
