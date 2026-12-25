// The context menus: what a right click on a commit, a branch, a remote branch, a tag, a stash, a
// remote or a worktree offers, and what dropping one branch on another asks. Each entry calls an
// action; the menus decide only what makes sense where (the current branch can't be deleted, …).

import { WIP } from "./app.js";
import { shortSha } from "./format.js";
import { menu } from "./overlay.js";
import { t } from "./words.js";

/**
 * @typedef {import("./overlay.js").MenuItem} MenuItem
 * @typedef {import("./parse.js").Ref} Ref
 * @typedef {{ copy(text: string): void, explain(sha: string): void, openRepo(path: string): void,
 *   history(path: string): void }} MenuHooks
 */

/**
 * @param {import("./app.js").App} app @param {HTMLElement} layer
 * @param {import("./actions.js").Actions} basic @param {import("./actions-history.js").HistoryActions} history
 * @param {MenuHooks} hooks
 */
export function createMenus(app, layer, basic, history, hooks) {
  const snap = () => /** @type {import("./repo.js").Snapshot} */ (app.get().snapshot);
  const at = (/** @type {MouseEvent} */ e) => ({ x: e.clientX, y: e.clientY });
  const current = () => snap().status.branch;
  /** The commit a ref names, as a commit object for cherry-pick and revert. */
  const commitOf = (/** @type {string} */ sha) => snap().commits.find((c) => c.sha === sha);

  /** @param {MouseEvent} event @param {import("./view-graph.js").Item} item */
  function commitMenu(event, item) {
    if (item.sha === WIP) return wipMenu(event);
    const commit = item.commit;
    if (!commit) return;
    const sha = commit.sha;
    const head = snap().status.oid === sha;
    const branch = current();
    /** @type {MenuItem[]} */
    const items = [
      {
        label: t("menu.checkout"),
        icon: "target",
        hint: t("menu.detached"),
        disabled: head,
        run: () =>
          void basic.checkout({
            kind: "tag",
            name: sha,
            full: sha,
            sha,
            upstream: null,
            ahead: 0,
            behind: 0,
            current: false,
            remote: null,
            date: 0,
            subject: "",
            gone: false,
          }),
      },
      {
        label: t("menu.branchHere"),
        icon: "branch",
        run: () => void history.createBranch(sha),
      },
      { label: t("menu.tagHere"), icon: "tag", run: () => void history.createTag(sha) },
      "-",
      {
        label: t("menu.cherryPick"),
        icon: "cherry",
        disabled: head,
        hint: branch ? t("menu.ontoBranch", { branch }) : undefined,
        run: () => void history.cherryPick(commit),
      },
      { label: t("menu.revert"), icon: "revert", run: () => void history.revert(commit) },
      {
        label: t("menu.mergeInto", { branch: branch ?? "HEAD" }),
        icon: "merge",
        disabled: head || !branch,
        run: () => void history.merge(sha),
      },
      {
        label: t("menu.rebaseOnto", { branch: branch ?? "HEAD" }),
        icon: "branch",
        disabled: head || !branch,
        run: () => void history.rebase(sha),
      },
      {
        label: t("menu.resetTo", { branch: branch ?? "HEAD" }),
        icon: "reset",
        disabled: head,
        items: [
          { label: t("menu.resetSoft"), run: () => void history.reset(sha, "soft") },
          { label: t("menu.resetMixed"), run: () => void history.reset(sha, "mixed") },
          {
            label: t("menu.resetHard"),
            danger: true,
            run: () => void history.reset(sha, "hard"),
          },
        ],
      },
      "-",
      { label: t("menu.explain"), icon: "sparkle", run: () => hooks.explain(sha) },
      {
        label: t("menu.copyId"),
        icon: "copy",
        hint: shortSha(sha),
        run: () => hooks.copy(sha),
      },
      { label: t("menu.copyMessage"), icon: "copy", run: () => hooks.copy(commit.subject) },
    ];
    menu(layer, at(event), items);
  }

  /** @param {MouseEvent} event */
  function wipMenu(event) {
    const s = snap().status;
    menu(layer, at(event), [
      {
        label: t("menu.stageAll"),
        icon: "plus",
        disabled: s.unstaged.length === 0,
        run: () => void basic.stage([]),
      },
      {
        label: t("menu.unstageAll"),
        icon: "minus",
        disabled: s.staged.length === 0,
        run: () => void basic.unstage([]),
      },
      { label: t("menu.stashChanges"), icon: "stash", run: () => void basic.stash() },
      "-",
      {
        label: t("menu.discardAll"),
        icon: "trash",
        danger: true,
        disabled: s.unstaged.length === 0,
        run: () => void basic.discard(s.unstaged),
      },
    ]);
  }

  /** @param {MouseEvent} event @param {Ref} ref */
  function refMenu(event, ref) {
    const branch = current();
    const name = ref.name;
    /** @type {MenuItem[]} */
    let items;
    if (ref.kind === "head") {
      items = [
        {
          label: ref.current ? t("menu.checkedOut") : t("menu.switchTo", { name }),
          icon: "check",
          disabled: ref.current,
          run: () => void basic.checkout(ref),
        },
        {
          label: t("menu.mergeRef", { name, branch: branch ?? "HEAD" }),
          icon: "merge",
          disabled: ref.current || !branch,
          run: () => void history.merge(name),
        },
        {
          label: t("menu.rebaseRef", { name, branch: branch ?? "HEAD" }),
          icon: "branch",
          disabled: ref.current || !branch,
          run: () => void history.rebase(name),
        },
        "-",
        ref.current
          ? {
              label: t("tool.pull"),
              icon: "pull",
              disabled: !ref.upstream,
              run: () => void basic.pull(),
            }
          : null,
        ref.current ? { label: t("tool.push"), icon: "push", run: () => void basic.push() } : null,
        {
          label: ref.upstream
            ? t("menu.tracks", { upstream: ref.upstream })
            : t("menu.trackRemote"),
          icon: "cloud",
          run: () => void history.setUpstream(ref),
        },
        {
          label: t("menu.branchFromHere"),
          icon: "branch",
          run: () => void history.createBranch(ref.sha),
        },
        { label: t("menu.rename"), icon: "edit", run: () => void history.renameBranch(ref) },
        {
          label: t("menu.delete"),
          icon: "trash",
          danger: true,
          disabled: ref.current,
          run: () => void history.deleteBranch(ref),
        },
        "-",
        { label: t("menu.copyName"), icon: "copy", run: () => hooks.copy(name) },
      ].filter(Boolean);
    } else if (ref.kind === "remote") {
      items = [
        {
          label: t("menu.checkoutAs", { name: name.replace(/^[^/]+\//, "") }),
          icon: "laptop",
          run: () => void basic.checkout(ref),
        },
        {
          label: t("menu.mergeInto", { branch: branch ?? "HEAD" }),
          icon: "merge",
          disabled: !branch,
          run: () => void history.merge(name),
        },
        {
          label: t("menu.rebaseRef", { name, branch: branch ?? "HEAD" }),
          icon: "branch",
          disabled: !branch,
          run: () => void history.rebase(name),
        },
        "-",
        {
          label: t("menu.deleteRemote"),
          icon: "trash",
          danger: true,
          run: () => void history.deleteRemoteBranch(ref),
        },
        { label: t("menu.copyName"), icon: "copy", run: () => hooks.copy(name) },
      ];
    } else {
      items = [
        {
          label: t("menu.checkoutTag"),
          icon: "target",
          hint: t("menu.detached"),
          run: () => void basic.checkout(ref),
        },
        {
          label: t("menu.branchFromHere"),
          icon: "branch",
          run: () => void history.createBranch(ref.sha),
        },
        {
          label: t("menu.pushTag"),
          icon: "push",
          disabled: snap().remotes.length === 0,
          run: () => void history.pushTag(ref),
        },
        "-",
        {
          label: t("menu.deleteTag"),
          icon: "trash",
          danger: true,
          run: () => void history.deleteTag(ref),
        },
        { label: t("menu.copyName"), icon: "copy", run: () => hooks.copy(name) },
      ];
    }
    menu(layer, at(event), /** @type {MenuItem[]} */ (items));
  }

  /** @param {MouseEvent} event @param {import("./view-sidebar.js").Entry} entry */
  function sideMenu(event, entry) {
    if (entry.kind === "ref") return refMenu(event, entry.ref);
    if (entry.kind === "stash") {
      const { stash } = entry;
      return menu(layer, at(event), [
        { label: t("menu.apply"), icon: "check", run: () => void basic.apply(stash.index) },
        { label: t("menu.pop"), icon: "pop", run: () => void basic.pop(stash.index) },
        "-",
        {
          label: t("menu.drop"),
          icon: "trash",
          danger: true,
          run: () => void basic.dropStash(stash),
        },
      ]);
    }
    if (entry.kind === "remote") {
      const { name } = entry;
      const url = snap().remotes.find((r) => r.name === name)?.url ?? "";
      return menu(layer, at(event), [
        {
          label: t("menu.fetchRemote", { name }),
          icon: "fetch",
          run: () =>
            void app.act(t("done.fetchedRemote", { name }), () => history.ops().fetchRemote(name)),
        },
        { label: t("menu.copyUrl"), icon: "copy", disabled: !url, run: () => hooks.copy(url) },
      ]);
    }
    const { worktree } = entry;
    return menu(layer, at(event), [
      {
        label: t("menu.openHere"),
        icon: "worktree",
        disabled: worktree.path === app.get().repo,
        run: () => hooks.openRepo(worktree.path),
      },
      { label: t("menu.copyPath"), icon: "copy", run: () => hooks.copy(worktree.path) },
    ]);
  }

  /**
   * A branch dropped on another (or on a commit): merge or rebase, with the current branch.
   * @param {MouseEvent | { clientX: number, clientY: number }} event @param {string} dragged @param {string} target
   */
  function dropMenu(event, dragged, target) {
    const branch = current();
    /** @type {MenuItem[]} */
    let items;
    if (branch && target === branch) {
      items = [
        {
          label: t("menu.mergeRef", { name: dragged, branch }),
          icon: "merge",
          run: () => void history.merge(dragged),
        },
        {
          label: t("menu.rebaseRef", { name: dragged, branch }),
          icon: "branch",
          run: () => void history.rebase(dragged),
        },
      ];
    } else if (branch && dragged === branch) {
      items = [
        {
          label: t("menu.rebaseRef", { name: target, branch }),
          icon: "branch",
          run: () => void history.rebase(target),
        },
        {
          label: t("menu.mergeRef", { name: target, branch }),
          icon: "merge",
          run: () => void history.merge(target),
        },
      ];
    } else {
      items = [
        {
          label: t("menu.switchFirst", { name: branch === target ? dragged : target }),
          disabled: true,
        },
      ];
    }
    menu(layer, { x: event.clientX, y: event.clientY }, [
      ...items,
      "-",
      { label: t("dialog.cancel"), icon: "x" },
    ]);
  }

  return { commitMenu, refMenu, sideMenu, dropMenu, wipMenu, commitOf };
}
