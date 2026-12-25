// The Files tab: folders with breadcrumbs, folders first, sizes and times, and the file chosen
// shown beside them with its line numbers. The source says how to list and read: a running
// container's own ls and head, or a volume's (files.js volumeSource).

import { button, fill, h, icon } from "./dom.js";
import { failedPart } from "./errors.js";
import { crumbs, isText, lsArgs, PREVIEW_BYTES, parentOf, parseLs, readArgs } from "./files.js";
import { bytes } from "./format.js";
import { t } from "./words.js";

/**
 * @typedef {import("./studio.js").App} App @typedef {import("./files.js").Entry} Entry
 * @typedef {{ key: string, start: string, root: string, ready(): string, ls(path: string): string[] | Promise<string[]>,
 *   read(path: string): string[] | Promise<string[]> }} Source `ready()` is "" when it can be read, else why not.
 */

/** A running container as a source of files. @param {import("./parse.js").Container} c @returns {Source} */
export function containerSource(c) {
  return {
    key: c.id,
    start: c.workdir || "/",
    root: "/",
    ready: () => (c.state === "running" ? "" : t("files.notRunning")),
    ls: (path) => lsArgs(c.id, path),
    read: (path) => readArgs(c.id, path),
  };
}

/** @param {App} app @param {Source} c */
export function createFilesView(app, c) {
  const prefs = app.prefs(`files:${c.key}`, { path: c.start });
  let path = prefs.path;
  /** @type {Entry[]} */
  let entries = [];
  /** @type {Entry | null} */
  let chosen = null;
  const trail = h("ol.desk-crumbs");
  const list = h("div.file-list", {
    role: "listbox",
    "aria-label": t("common.files"),
    tabindex: "0",
  });
  const preview = h("div.file-preview");
  const element = h(
    "section.files-view",
    null,
    h(
      "div.files-bar",
      null,
      button({
        label: t("files.up"),
        icon: "arrowLeft",
        hideLabel: true,
        onClick: () => go(parentOf(path)),
      }),
      h("nav", { "aria-label": t("files.folder") }, trail),
      h("span.grow"),
      button({
        label: t("files.reload"),
        icon: "restart",
        hideLabel: true,
        onClick: () => go(path),
      }),
      button({
        label: t("files.copyPath"),
        icon: "copy",
        hideLabel: true,
        onClick: () => void app.act.copy(chosen?.path ?? path, t("files.thePath")),
      }),
    ),
    h("div.files-split", null, list, preview),
  );

  /** Never above the source's root (a volume's mount point). */
  const within = (/** @type {string} */ at) =>
    c.root === "/" || at === c.root || at.startsWith(`${c.root}/`);

  const showPreview = async (/** @type {Entry} */ e) => {
    chosen = e;
    for (const el of list.querySelectorAll(".file-row"))
      el.classList.toggle("chosen", /** @type {HTMLElement} */ (el).dataset.path === e.path);
    preview.replaceChildren(h("p.muted.pad", null, t("files.reading")));
    try {
      const { stdout } = await app.docker(await c.read(e.path), { timeoutMs: 30_000 });
      if (!isText(stdout)) {
        preview.replaceChildren(
          h(
            "div.preview-empty",
            null,
            icon("file", 28),
            h("b", null, e.name),
            h("p", null, t("files.binary", { size: bytes(e.size) })),
          ),
        );
        return;
      }
      const lines = stdout.split("\n");
      if (lines.at(-1) === "") lines.pop();
      fill(
        preview,
        h(
          "header.preview-head",
          null,
          icon("file", 14),
          h("b", null, e.name),
          h("small.muted", null, bytes(e.size)),
          h("span.grow"),
          button({
            label: t("files.copyText"),
            icon: "copy",
            hideLabel: true,
            onClick: () => void app.act.copy(stdout, t("files.theText")),
          }),
        ),
        h(
          "pre.code",
          null,
          lines.map((text, i) =>
            h("div.code-line", null, h("span.ln", null, String(i + 1)), h("span", null, text)),
          ),
        ),
        e.size > PREVIEW_BYTES
          ? h(
              "p.muted.pad",
              null,
              t("files.firstOf", { shown: bytes(PREVIEW_BYTES), total: bytes(e.size) }),
            )
          : null,
      );
    } catch (error) {
      preview.replaceChildren(
        failedPart(error, t("files.readFailed", { name: e.name }), () => void showPreview(e)),
      );
    }
  };

  const draw = () => {
    const way = crumbs(path).filter((crumb) => within(crumb.path));
    fill(
      trail,
      ...way.map((crumb, i) =>
        h(
          "li",
          null,
          i === way.length - 1
            ? h("span.desk-crumb", { "aria-current": "page" }, crumb.name)
            : h("button.desk-crumb", { type: "button", onClick: () => go(crumb.path) }, crumb.name),
        ),
      ),
    );
    list.replaceChildren(
      ...entries.map((e) =>
        h(
          `button.desk-btn.desk-btn-quiet.file-row.k-${e.kind}`,
          {
            type: "button",
            role: "option",
            dataset: { path: e.path },
            title: e.target ? `${e.name} → ${e.target}` : e.name,
            onClick: () =>
              e.kind === "dir" || (e.kind === "link" && !e.name.includes("."))
                ? go(e.path)
                : void showPreview(e),
          },
          icon(e.kind === "dir" ? "folder" : e.kind === "link" ? "link" : "file", 15),
          h(
            "span.file-name",
            null,
            e.name,
            e.target ? h("small.muted", null, ` → ${e.target}`) : null,
          ),
          h("span.file-size", null, e.kind === "file" ? bytes(e.size) : ""),
          h("span.file-time", null, e.modified),
          h("span.file-mode.mono", null, e.mode),
        ),
      ),
    );
    if (!entries.length) list.append(h("p.muted.pad", null, t("files.empty")));
  };

  const go = async (/** @type {string} */ wanted) => {
    const next = within(wanted) ? wanted : c.root;
    const why = c.ready();
    if (why) {
      list.replaceChildren(h("div.preview-empty", null, icon("folder", 28), h("p", null, why)));
      return;
    }
    list.replaceChildren(h("p.muted.pad", null, t("files.listing")));
    try {
      const { stdout } = await app.docker(await c.ls(next), { timeoutMs: 30_000 });
      path = next;
      prefs.path = next;
      entries = parseLs(stdout, next);
      draw();
    } catch (error) {
      list.replaceChildren(failedPart(error, t("files.listFailed"), () => void go(next)));
    }
  };

  preview.replaceChildren(
    h("div.preview-empty", null, icon("file", 28), h("p", null, t("files.choose"))),
  );
  void go(path);
  return { element, keep: true, dispose() {} };
}
