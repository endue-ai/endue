// The left side: the repository's branches (local, by remote), tags, stashes and worktrees, each a
// section that folds, with a filter on top. A click shows the commit in the graph, a double click
// switches to the branch, a right click opens its menu, and a branch drags onto another.

import { treeKeys } from "@endue-ai/ui";
import { fill, h, icon } from "./dom.js";
import { relativeTime } from "./format.js";
import { t } from "./words.js";

/**
 * @typedef {import("./app.js").App} App
 * @typedef {import("./parse.js").Ref} Ref
 * @typedef {{ kind: "ref", ref: Ref } | { kind: "stash", stash: import("./parse.js").Stash } |
 *   { kind: "worktree", worktree: import("./parse.js").Worktree } | { kind: "remote", name: string }} Entry
 * @typedef {{ onReveal?(sha: string): void, onCheckout?(ref: Ref): void,
 *   onMenu?(event: MouseEvent, entry: Entry): void, onDropRef?(ref: string, target: Ref, event: DragEvent): void,
 *   onStash?(stash: import("./parse.js").Stash): void }} Hooks
 */

/** @param {App} app @param {HTMLElement} host @param {Hooks} [hooks] */
export function createSidebar(app, host, hooks = {}) {
  const folded = new Set(["tags", "worktrees"]);
  const filter = h("input.desk-field.side-filter", {
    type: "search",
    onInput: () => draw(),
  });
  const body = h("div.desk-tree.side-body", { role: "tree" });
  treeKeys(body);
  host.replaceChildren(h("div.side-search", null, filter), body);

  function draw() {
    const { snapshot } = app.get();
    filter.placeholder = t("side.filter");
    filter.setAttribute("aria-label", t("side.filterLabel"));
    body.setAttribute("aria-label", t("side.tree"));
    if (!snapshot) {
      fill(body, h("p.side-empty", null, t("side.empty")));
      return;
    }
    const words = filter.value.toLowerCase().trim();
    const keep = (/** @type {string} */ name) => words === "" || name.toLowerCase().includes(words);
    const heads = snapshot.refs.filter((r) => r.kind === "head" && keep(r.name));
    const remotes = snapshot.refs.filter((r) => r.kind === "remote" && keep(r.name));
    const tags = snapshot.refs
      .filter((r) => r.kind === "tag" && keep(r.name))
      .sort((a, b) => b.date - a.date);
    const stashes = snapshot.stashes.filter((s) => keep(s.message));
    const trees = snapshot.worktrees.filter((tree) => keep(tree.path));

    const remoteNames = [
      ...new Set([...snapshot.remotes.map((r) => r.name), ...remotes.map((r) => r.remote ?? "")]),
    ].filter(Boolean);
    fill(
      body,
      section(
        "local",
        t("side.local"),
        "laptop",
        heads.length,
        tree(heads, (ref) => ref.name, "local"),
      ),
      section(
        "remote",
        t("side.remote"),
        "cloud",
        remotes.length,
        remoteNames.map((name) => {
          const mine = remotes.filter((r) => r.remote === name);
          return group(
            `remote:${name}`,
            name,
            "cloud",
            mine.length,
            1,
            tree(mine, (ref) => ref.name.slice(name.length + 1), `remote:${name}`, 2),
            { kind: "remote", name },
          );
        }),
      ),
      section(
        "tags",
        t("side.tags"),
        "tag",
        tags.length,
        tags.map((ref) => refRow(ref, ref.name, 1)),
      ),
      section(
        "stashes",
        t("side.stashes"),
        "stash",
        stashes.length,
        stashes.map((stash) =>
          h(
            "div.desk-tree-row",
            {
              role: "treeitem",
              "aria-level": 2,
              style: { "--desk-depth": "1" },
              title: stash.name,
              onClick: () => hooks.onStash?.(stash),
              onContextmenu: (/** @type {MouseEvent} */ e) => {
                e.preventDefault();
                hooks.onMenu?.(e, { kind: "stash", stash });
              },
            },
            h("span.desk-tree-twisty"),
            icon("stash", 14),
            h("span.desk-tree-name", null, stash.message || stash.name),
            h("span.desk-tree-meta", null, relativeTime(stash.date)),
          ),
        ),
      ),
      section(
        "worktrees",
        t("side.worktrees"),
        "worktree",
        trees.length,
        trees.map((tree) =>
          h(
            "div.desk-tree-row",
            {
              role: "treeitem",
              "aria-level": 2,
              style: { "--desk-depth": "1" },
              title: tree.path,
              onContextmenu: (/** @type {MouseEvent} */ e) => {
                e.preventDefault();
                hooks.onMenu?.(e, { kind: "worktree", worktree: tree });
              },
            },
            h("span.desk-tree-twisty"),
            icon("worktree", 14),
            h("span.desk-tree-name", null, tree.path.split("/").pop() ?? tree.path),
            h(
              "span.desk-tree-meta",
              null,
              tree.branch ?? t(tree.bare ? "side.bare" : "status.detached"),
            ),
          ),
        ),
      ),
    );
  }

  /**
   * @param {string} id @param {string} title @param {keyof typeof import("./icons.js").ICONS} iconName
   * @param {number} count @param {(HTMLElement | HTMLElement[])[] | HTMLElement[]} children
   */
  function section(id, title, iconName, count, children) {
    const open = !folded.has(id);
    return h(
      "div.side-section",
      null,
      h(
        "div.desk-tree-row.side-head",
        {
          role: "treeitem",
          "aria-level": 1,
          "aria-expanded": String(open),
          onClick: () => {
            if (folded.has(id)) folded.delete(id);
            else folded.add(id);
            draw();
          },
        },
        h("span.desk-tree-twisty"),
        icon(iconName, 14),
        h("span.desk-tree-name", null, title),
        h("span.desk-tree-meta", null, count),
      ),
      open ? h("div", { role: "group" }, ...children.flat()) : null,
    );
  }

  /**
   * A folder inside a section: a remote, or a part of branch names before a slash.
   * @param {string} id @param {string} name @param {"cloud" | "folder"} iconName @param {number} count
   * @param {number} depth @param {HTMLElement[]} children @param {Entry} [entry]
   */
  function group(id, name, iconName, count, depth, children, entry) {
    const open = !folded.has(id);
    return h(
      "div",
      { role: "group" },
      h(
        "div.desk-tree-row",
        {
          role: "treeitem",
          "aria-level": depth + 1,
          "aria-expanded": String(open),
          style: { "--desk-depth": String(depth) },
          onClick: () => {
            if (folded.has(id)) folded.delete(id);
            else folded.add(id);
            draw();
          },
          onContextmenu: entry
            ? (/** @type {MouseEvent} */ e) => {
                e.preventDefault();
                hooks.onMenu?.(e, entry);
              }
            : undefined,
        },
        h("span.desk-tree-twisty"),
        icon(iconName === "cloud" ? "cloud" : open ? "folderOpen" : "folder", 14),
        h("span.desk-tree-name", null, name),
        h("span.desk-tree-meta", null, count),
      ),
      open ? children : null,
    );
  }

  /**
   * Refs as a tree on the slashes of their names, `cut` parts of which are the folders over it.
   * @param {Ref[]} refs @param {(ref: Ref) => string} nameOf @param {string} prefix
   * @returns {HTMLElement[]}
   */
  function tree(refs, nameOf, prefix, depth = 1, cut = 0) {
    /** @type {Map<string, Ref[]>} */
    const folders = new Map();
    /** @type {HTMLElement[]} */
    const leaves = [];
    for (const ref of refs) {
      const rest = nameOf(ref).split("/").slice(cut);
      if (rest.length > 1) {
        const key = rest[0] ?? "";
        folders.set(key, [...(folders.get(key) ?? []), ref]);
      } else leaves.push(refRow(ref, rest[0] ?? ref.name, depth));
    }
    const out = [...folders].map(([name, inside]) =>
      group(
        `${prefix}/${name}`,
        name,
        "folder",
        inside.length,
        depth,
        tree(inside, nameOf, `${prefix}/${name}`, depth + 1, cut + 1),
      ),
    );
    return [...out, ...leaves];
  }

  /** @param {Ref} ref @param {string} label @param {number} depth */
  function refRow(ref, label, depth) {
    const el = h(
      "div.desk-tree-row.side-ref",
      {
        role: "treeitem",
        "aria-level": depth + 1,
        "aria-current": ref.current ? "true" : undefined,
        title: ref.subject ? `${ref.name} — ${ref.subject}` : ref.name,
        style: { "--desk-depth": String(depth) },
        draggable: ref.kind === "tag" ? undefined : "true",
        onClick: () => hooks.onReveal?.(ref.sha),
        onDblclick: () => hooks.onCheckout?.(ref),
        onContextmenu: (/** @type {MouseEvent} */ e) => {
          e.preventDefault();
          hooks.onMenu?.(e, { kind: "ref", ref });
        },
        onDragstart: (/** @type {DragEvent} */ e) => {
          e.dataTransfer?.setData("application/x-git-ref", ref.name);
        },
        onDragover: (/** @type {DragEvent} */ e) => {
          if (ref.kind === "tag" || !e.dataTransfer?.types.includes("application/x-git-ref"))
            return;
          e.preventDefault();
          el.classList.add("is-drop");
        },
        onDragleave: () => el.classList.remove("is-drop"),
        onDrop: (/** @type {DragEvent} */ e) => {
          el.classList.remove("is-drop");
          const name = e.dataTransfer?.getData("application/x-git-ref");
          if (name && name !== ref.name) hooks.onDropRef?.(name, ref, e);
        },
      },
      h("span.desk-tree-twisty"),
      icon(ref.current ? "check" : ref.kind === "tag" ? "tag" : "branch", 14),
      h("span.desk-tree-name", null, label),
      ref.ahead
        ? h(
            "span.side-track.is-ahead",
            { title: t("side.toPush", { count: ref.ahead }) },
            icon("arrowUp", 11),
            ref.ahead,
          )
        : null,
      ref.behind
        ? h(
            "span.side-track.is-behind",
            { title: t("side.toPull", { count: ref.behind }) },
            icon("arrowDown", 11),
            ref.behind,
          )
        : null,
      ref.gone
        ? h("span.side-track.is-gone", { title: t("side.gone") }, t("side.goneShort"))
        : null,
    );
    return el;
  }

  app.subscribe((state, previous) => {
    if (state.snapshot !== previous.snapshot || state.lang !== previous.lang) draw();
  });
  draw();
  return { focusFilter: () => filter.focus() };
}
