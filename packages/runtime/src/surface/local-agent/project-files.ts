/** A directory tree rooted in the project of the chat on screen. */
import type { AgentsProjectFilesResult, CodexProjectEntry } from "@endue-ai/bridge";
import type { ShellCtx } from "../../shell/context";
import { shellText } from "../../shell/copy";
import { h, render } from "../../shell/dom";
import { icon } from "../../shell/icons";
import { localText } from "./copy";
import type { Notice } from "./model";

/** A path as the filter compares it: a Mac's Finder writes a Korean name in its parts. */
const folded = (path: string) => path.normalize("NFC").toLowerCase();
const projectName = (root: string) => root.split(/[\\/]/).filter(Boolean).at(-1) ?? root;

export function mountProjectFiles(
  ctx: ShellCtx,
  rootForView: () => string | undefined,
  notice: Notice,
) {
  const tr = (key: Parameters<typeof localText>[1], vars?: Record<string, string | number>) =>
    localText(ctx.store.get().lang, key, vars);
  let open = false;
  let root: string | undefined;
  let generation = 0;
  const directories = new Map<string, AgentsProjectFilesResult>();
  const expanded = new Set<string>();
  const loading = new Set<string>();
  const toggle = h("button", {
    class: "btn btn-xs btn-outline local-files-toggle",
    type: "button",
  });
  const panel = h("aside", { class: "local-file-panel", hidden: true });
  const tree = h("div", { class: "local-file-tree" });
  const name = h("strong", { class: "local-files-root" });
  const close = h(
    "button",
    {
      class: "btn btn-xs",
      type: "button",
      onClick: () => {
        open = false;
        update();
      },
    },
    icon("close", 14),
  );
  const filter = h("input", { class: "input desk-search local-file-filter", type: "search" });
  panel.append(h("header", { class: "local-panel-head" }, name, close), filter, tree);

  async function read(directory: string): Promise<void> {
    const local = ctx.bridge.localAgents;
    if (!root || !local?.projectFiles || loading.has(directory) || directories.has(directory))
      return;
    const mine = generation;
    loading.add(directory);
    drawTree();
    try {
      const part = await local.projectFiles(root, directory === root ? undefined : directory);
      if (mine === generation) directories.set(directory, part);
    } catch (error) {
      if (mine === generation)
        notice({ title: tr("folderFailed"), error, retry: () => void read(directory) });
    } finally {
      if (mine === generation) {
        loading.delete(directory);
        drawTree();
      }
    }
  }

  function drawTree(): void {
    const query = folded(filter.value.trim());
    const data = root ? directories.get(root) : undefined;
    const unique = new Map<string, CodexProjectEntry>();
    for (const folder of directories.values()) {
      for (const file of folder.entries) unique.set(file.path, file);
    }
    const found = query
      ? [...unique.values()].filter((file) => folded(file.path).includes(query))
      : undefined;
    const rows = (entries: CodexProjectEntry[], depth: number): HTMLElement =>
      h(
        "ul",
        {},
        entries.map((file) =>
          h(
            "li",
            {},
            h(
              "button",
              {
                class: "menu-item local-file-entry",
                type: "button",
                title: file.path,
                "aria-expanded": file.directory ? String(expanded.has(file.path)) : undefined,
                "data-key": `local-file-${file.path}`,
                style: { "--file-depth": depth },
                onClick: () => {
                  if (file.directory) {
                    if (!expanded.delete(file.path)) {
                      expanded.add(file.path);
                      void read(file.path);
                    }
                    filter.value = "";
                    drawTree();
                  } else {
                    void ctx.runtime.commands
                      .run("desk.files.open", { path: file.path })
                      .catch((error: unknown) => notice({ title: tr("openFailed"), error }));
                  }
                },
              },
              icon(file.directory ? "folder" : "file", 15),
              h("span", {}, query && root ? file.path.slice(root.length + 1) : file.name),
            ),
            file.directory && !query && expanded.has(file.path)
              ? directories.has(file.path)
                ? rows(directories.get(file.path)?.entries ?? [], depth + 1)
                : loading.has(file.path)
                  ? h("p", { class: "local-empty pop-muted" }, tr("reading"))
                  : null
              : null,
          ),
        ),
      );
    render(tree, () => {
      const entries = found ?? data?.entries ?? [];
      return [
        entries.length
          ? rows(entries, 0)
          : h(
              "p",
              { class: "local-empty pop-muted" },
              root && loading.has(root) ? tr("reading") : tr("filesEmpty"),
            ),
        data?.truncated ? h("p", { class: "local-empty pop-muted" }, tr("filesTruncated")) : null,
      ];
    });
  }

  filter.addEventListener("input", drawTree);
  toggle.addEventListener("click", () => {
    open = !open;
    update();
  });
  function update(): void {
    const next = rootForView();
    if (next !== root) {
      root = next;
      generation += 1;
      directories.clear();
      expanded.clear();
      loading.clear();
      filter.value = "";
    }
    toggle.disabled = !root || !ctx.bridge.localAgents?.projectFiles;
    toggle.setAttribute("aria-expanded", String(open && !toggle.disabled));
    toggle.title = tr("projectFiles");
    render(toggle, () => [icon("panel", 15), tr("projectFiles")]);
    panel.hidden = !open || toggle.disabled;
    name.textContent = root ? projectName(root) : tr("projectFiles");
    name.title = root ?? "";
    filter.placeholder = tr("fileFilter");
    filter.setAttribute("aria-label", tr("fileFilter"));
    close.setAttribute("aria-label", shellText(ctx.store.get().lang, "close"));
    if (!panel.hidden && root) void read(root);
    drawTree();
  }
  return {
    toggle,
    panel,
    update,
    off: () => {
      generation += 1;
    },
  };
}
