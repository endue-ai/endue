// The window's frame: the toolbar (repository, branch, undo, the remote operations, branch and
// stash, search, AI, Open Git), the status bar, and the welcome page that opens a repository.

import { errorPanel, showStatus } from "@endue-ai/ui";
import { fill, h, icon } from "./dom.js";
import { pairButton } from "./pair.js";
import { nameOf } from "./repo.js";
import { failure, operationName, t } from "./words.js";

/**
 * @typedef {import("./app.js").App} App
 * @typedef {"repo" | "branch" | "undo" | "redo" | "fetch" | "pull" | "push" | "new-branch" | "stash"
 *   | "pop" | "ai" | "sidebar" | "refresh" | "search" | "origin"} ToolAction
 * @typedef {"text" | "code" | "path"} SearchMode
 * @typedef {{ onTool(action: ToolAction, event: MouseEvent): void, onOpen(path: string): void,
 *   onSearch(query: string, mode: SearchMode): void, onJump?(step: number): void,
 *   onPair(): void }} Hooks
 */

const MODES = /** @type {const} */ (["text", "code", "path"]);

/** @param {App} app @param {HTMLElement} host @param {Hooks} hooks */
export function createToolbar(app, host, hooks) {
  /** The tools' words, set again when the language changes: `[element, id, title id]`. @type {[HTMLElement, string, string | undefined][]} */
  const worded = [];
  /** @param {ToolAction} action @param {keyof typeof import("./icons.js").ICONS} iconName @param {string} label @param {string} [title] */
  const tool = (action, iconName, label, title) => {
    const text = h("span.tool-label");
    const el = h(
      "button.desk-btn.desk-btn-quiet.tool",
      {
        type: "button",
        dataset: { action },
        onClick: (/** @type {MouseEvent} */ e) => hooks.onTool(action, e),
      },
      icon(iconName, 18),
      text,
    );
    worded.push([text, label, undefined], [el, title ?? label, "title"]);
    return el;
  };
  const repoButton = h("button.desk-btn.desk-btn-quiet.picker", {
    type: "button",
    onClick: (/** @type {MouseEvent} */ e) => hooks.onTool("repo", e),
  });
  const branchButton = h("button.desk-btn.desk-btn-quiet.picker", {
    type: "button",
    onClick: (/** @type {MouseEvent} */ e) => hooks.onTool("branch", e),
  });
  const pullBadge = h("span.tool-badge", { hidden: true });
  const pushBadge = h("span.tool-badge", { hidden: true });
  const search = /** @type {HTMLInputElement} */ (
    h("input.desk-field.tool-search", {
      type: "search",
      onInput: () => hooks.onSearch(search.value, /** @type {SearchMode} */ (mode.value)),
      onKeydown: (/** @type {KeyboardEvent} */ e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          hooks.onJump?.(e.shiftKey ? -1 : 1);
        }
      },
    })
  );
  const mode = /** @type {HTMLSelectElement} */ (
    h(
      "select.desk-field.tool-mode",
      {
        onChange: () => {
          words();
          hooks.onSearch(search.value, /** @type {SearchMode} */ (mode.value));
        },
      },
      ...MODES.map((value) => h("option", { value })),
    )
  );
  const count = h("span.tool-count", { "aria-live": "polite" });
  const pull = tool("pull", "pull", "tool.pull");
  pull.append(pullBadge);
  const push = tool("push", "push", "tool.push");
  push.append(pushBadge);
  const originButton = tool("origin", "cloud", "tool.origin", "tool.originTitle");
  originButton.setAttribute("aria-pressed", "false");
  // The toolbar is the window's header: its last group is the header's actions.
  const pair = pairButton(hooks.onPair);
  worded.push([pair, "pair.open", undefined]);
  host.replaceChildren(
    h(
      "div.tool-group.pickers",
      null,
      repoButton,
      h("span.tool-sep", null, icon("chevronRight", 14)),
      branchButton,
    ),
    h("div.tool-group.origin-navigation", null, originButton),
    h(
      "div.tool-group",
      null,
      tool("undo", "undo", "tool.undo", "tool.undoTitle"),
      tool("redo", "redo", "tool.redo"),
    ),
    h("div.tool-group", null, tool("fetch", "fetch", "tool.fetch"), pull, push),
    h(
      "div.tool-group",
      null,
      tool("new-branch", "branch", "tool.branch", "tool.branchTitle"),
      tool("stash", "stash", "tool.stash"),
      tool("pop", "pop", "tool.pop", "tool.popTitle"),
    ),
    h("div.tool-spacer"),
    h("div.tool-search-wrap", null, mode, h("span.tool-search-box", null, search, count)),
    h(
      "div.tool-group",
      null,
      tool("ai", "sparkle", "tool.ai", "tool.aiTitle"),
      tool("refresh", "refresh", "tool.refresh"),
    ),
    h("div.tool-group.desk-header-actions", null, pair),
  );

  /** The words of what is built once: labels, titles, the search box. */
  function words() {
    for (const [el, id, attribute] of worded)
      if (attribute) el.setAttribute(attribute, t(id));
      else el.textContent = t(id);
    search.placeholder = t(`search.placeholder.${mode.value}`);
    search.setAttribute("aria-label", t("search.label"));
    mode.setAttribute("aria-label", t("search.what"));
    for (const option of mode.options) option.textContent = t(`search.mode.${option.value}`);
  }

  function draw() {
    const { snapshot, repo, center } = app.get();
    const onOrigin = center === "origin";
    originButton.setAttribute("aria-pressed", String(onOrigin));
    originButton.title = t(onOrigin ? "tool.originBack" : "tool.originTitle");
    fill(
      repoButton,
      icon("repo", 16),
      h(
        "span.picker-text",
        null,
        h("small", null, t("tool.repository")),
        // The repository's name is the window's title: the toolbar is its header row.
        h("b.desk-bar-title", null, repo ? nameOf(repo) : t("tool.open")),
      ),
      icon("chevronDown", 14),
    );
    const status = snapshot?.status;
    const branch = status
      ? (status.branch ?? t("tool.detachedAt", { sha: (status.oid ?? "").slice(0, 7) }))
      : "—";
    fill(
      branchButton,
      icon("branch", 16),
      h("span.picker-text", null, h("small", null, t("tool.branchSmall")), h("b", null, branch)),
      icon("chevronDown", 14),
    );
    pullBadge.hidden = !status?.behind;
    pullBadge.textContent = String(status?.behind ?? "");
    pushBadge.hidden = !status?.ahead;
    pushBadge.textContent = String(status?.ahead ?? "");
    for (const el of host.querySelectorAll("button.tool")) {
      /** @type {HTMLButtonElement} */ (el).disabled =
        !snapshot && /** @type {HTMLElement} */ (el).dataset.action !== "refresh";
    }
  }
  app.subscribe((state, previous) => {
    if (state.lang !== previous.lang) words();
    if (
      state.snapshot !== previous.snapshot ||
      state.repo !== previous.repo ||
      state.center !== previous.center ||
      state.lang !== previous.lang
    )
      draw();
  });
  words();
  draw();
  return {
    focusSearch: () => search.focus(),
    focusOrigin: () => originButton.focus(),
    setSearch: (/** @type {string} */ q) => {
      search.value = q;
    },
    /** `3 of 12`, `none`, or nothing while there is no query: the text, as `t` made it. */
    setCount: (/** @type {string} */ text) => {
      count.textContent = text;
    },
  };
}

/**
 * The line over the status bar: why the last thing failed, until it is put away or something else is
 * said; else that the open repository could not be read again. Without one the welcome page has it.
 * @param {App} app @param {HTMLElement} line
 */
export function createTrouble(app, line) {
  function draw() {
    const { trouble, error, repo } = app.get();
    const unread = error && repo ? failure(t("failed.refresh"), error) : null;
    if (trouble) showStatus(line, { ...trouble, dismiss: () => app.set({ trouble: null }) });
    else if (unread)
      showStatus(line, {
        ...unread,
        retry: () => void app.refresh(),
        dismiss: () => app.set({ error: null }),
      });
    else showStatus(line, null);
  }
  app.subscribe(draw);
  draw();
}

/** @param {App} app @param {HTMLElement} host */
export function createStatusbar(app, host) {
  function draw() {
    const { snapshot, notice, busy, loading } = app.get();
    const s = snapshot?.status;
    fill(
      host,
      h("span.sb-item", null, icon("repo", 13), snapshot?.root ?? t("status.noRepository")),
      s
        ? h(
            "span.sb-item",
            null,
            icon("branch", 13),
            s.branch ?? t("status.detached"),
            s.upstream ? h("span.sb-dim", null, ` → ${s.upstream}`) : null,
            s.ahead ? h("span.sb-ahead", null, ` ↑${s.ahead}`) : null,
            s.behind ? h("span.sb-behind", null, ` ↓${s.behind}`) : null,
          )
        : null,
      snapshot?.operation
        ? h(
            "span.sb-item.sb-warn",
            null,
            icon("alert", 13),
            t("status.inProgress", { operation: operationName(snapshot.operation) }),
          )
        : null,
      h("span.sb-spacer"),
      notice ? h("span.sb-item", { class: `sb-${notice.tone}` }, notice.text) : null,
      busy || loading
        ? h(
            "span.sb-item.sb-busy",
            null,
            h("span.spinner"),
            t(busy ? "status.busy" : "status.reading"),
          )
        : null,
      snapshot
        ? h(
            "span.sb-item.sb-dim",
            null,
            t("status.commits", { count: snapshot.commits.length, more: snapshot.more ? "+" : "" }),
          )
        : null,
    );
  }
  app.subscribe(draw);
  draw();
}

/** The page shown while no repository is open: a path to type and the recent ones. */
/**
 * @param {App} app
 * @param {(path: string) => void} onOpen
 * @param {() => void} onPair The header's Open Git.
 */
export function welcome(app, onOpen, onPair) {
  const { recent, error } = app.get();
  const field = h("input.desk-field.welcome-field", {
    type: "text",
    placeholder: t("welcome.path"),
    "aria-label": t("welcome.pathLabel"),
    spellcheck: "false",
  });
  const form = h(
    "form.welcome-form",
    {
      onSubmit: (/** @type {SubmitEvent} */ e) => {
        e.preventDefault();
        const path = /** @type {HTMLInputElement} */ (field).value.trim();
        if (path) onOpen(path);
      },
    },
    field,
    h(
      "button.desk-btn.desk-btn-primary",
      { type: "submit" },
      icon("folderOpen", 16),
      t("welcome.open"),
    ),
  );
  return h(
    "div.welcome",
    null,
    h(
      "div.welcome-card",
      null,
      h("div.welcome-mark", null, icon("merge", 34)),
      h(
        "div.desk-header.welcome-head",
        null,
        h(
          "div.desk-header-text",
          null,
          // The window's title bar names the app: here its name is for those who read by headings.
          h("h1.desk-header-title.sr-only", null, "Git Studio"),
          h("p.desk-header-desc", null, t("welcome.intro")),
        ),
        h("div.desk-header-actions", null, pairButton(onPair)),
      ),
      form,
      error ? errorPanel(document, failure(t("welcome.failed"), error)) : null,
      recent.length
        ? h(
            "div.welcome-recent.desk-list",
            null,
            h("h2.desk-list-header", null, t("welcome.recent")),
            ...recent.map((path) =>
              h(
                "button.desk-row.desk-list-row.welcome-repo",
                { type: "button", onClick: () => onOpen(path) },
                h("span.desk-list-lead", null, icon("repo", 16)),
                h(
                  "span.desk-list-text",
                  null,
                  h("b.desk-list-title", null, nameOf(path)),
                  h("small.desk-list-desc", null, path),
                ),
              ),
            ),
          )
        : null,
    ),
  );
}
