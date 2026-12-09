// A folder's or collection's own page: its name and where it lives, then Overview (what is in it
// and its notes), and the sections it shares with requests (Headers, Auth, and those later
// features add). Everything in it applies to every request below it.

import { button, h, icon, keys, methodBadge } from "./dom.js";
import { methodClass } from "./model.js";
import { docsEditor } from "./section-docs.js";
import { addSections, requestPane } from "./view-request.js";
import { t } from "./words.js";

/**
 * @typedef {import("./studio.js").Studio} Studio
 * @typedef {import("./app.js").Tab} Tab
 * @typedef {import("./collection-fs.js").Node} Node
 */

/** Count the requests and folders under nodes. @param {Node[]} nodes */
export function countNodes(nodes) {
  let requests = 0;
  let folders = 0;
  /** @type {Record<string, number>} */
  const methods = {};
  const walk = (/** @type {Node[]} */ list) => {
    for (const n of list) {
      if (n.type === "request") {
        requests++;
        methods[n.method] = (methods[n.method] ?? 0) + 1;
      } else {
        folders++;
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return { requests, folders, methods };
}

/** The nodes directly under a group tab's folder or collection. @param {Studio} S @param {Tab} tab */
function childrenOf(S, tab) {
  const coll = tab.ref && S.collections.byPath(tab.ref.collection);
  if (!coll || !tab.ref) return { coll: undefined, nodes: [] };
  if (tab.ref.path === coll.path) return { coll, nodes: coll.children };
  const node = S.collections.locate(coll, tab.ref.path)?.node;
  return { coll, nodes: node?.type === "folder" ? node.children : [] };
}

/** @param {Studio} S @param {Tab} tab */
function overview(S, tab) {
  const { coll, nodes } = childrenOf(S, tab);
  const counts = countNodes(nodes);
  const isRoot = coll && tab.ref?.path === coll.path;
  const docs = docsEditor(S, tab, { minLines: 12 });
  const stat = (/** @type {number} */ count, /** @type {string} */ label) =>
    h(
      "div.as-stat-card",
      null,
      h("strong", null, String(count)),
      h("span", null, t(label, { count })),
    );
  const list = h(
    "div.as-over-list",
    null,
    ...nodes.slice(0, 40).map((n) =>
      h(
        "button.desk-row.as-over-row",
        {
          type: "button",
          onClick: () => (coll ? S.openNode(coll, n) : undefined),
        },
        n.type === "request" ? methodBadge(n.method, methodClass(n.method)) : icon("folder", 15),
        h("span.as-over-name", null, n.name),
        n.type === "folder"
          ? h(
              "span.as-over-meta",
              null,
              t("group.requestCount", { count: countNodes(n.children).requests }),
            )
          : null,
      ),
    ),
  );
  return {
    el: h(
      "div.as-section.as-overview",
      null,
      h(
        "div.as-stats",
        null,
        stat(counts.requests, "group.requests"),
        stat(counts.folders, "group.folders"),
        ...(isRoot && coll ? [stat(coll.envs.length, "group.environments")] : []),
        h(
          "div.as-methods",
          null,
          ...Object.entries(counts.methods).map(([m, n]) =>
            h("span.as-method-count", null, methodBadge(m, methodClass(m)), String(n)),
          ),
        ),
      ),
      h(
        "div.as-over-cols",
        null,
        h("div.as-over-col", null, h("h3", null, t("group.notes")), docs),
        h(
          "div.as-over-col",
          null,
          h("h3", null, t("group.inside")),
          nodes.length ? list : h("p.as-hint", null, t("group.nothing")),
        ),
      ),
    ),
  };
}

addSections([{ id: "overview", label: "section.overview", group: "only", draw: overview }]);

/** @param {Studio} S @param {Tab} tab */
export function groupPane(S, tab) {
  const coll = tab.ref && S.collections.byPath(tab.ref.collection);
  const isRoot = coll && tab.ref?.path === coll.path;
  const name = /** @type {HTMLInputElement} */ (
    h("input.desk-field.as-group-name", {
      type: "text",
      value: tab.req.name,
      "aria-label": t("coll.name"),
    })
  );
  name.addEventListener("input", () => {
    tab.req.name = name.value;
    S.app.emit("req", { field: "name" });
  });
  const head = h(
    "div.as-group-head",
    null,
    h("span.as-group-icon", null, icon(isRoot ? "collections" : "folder", 20)),
    h(
      "div.as-group-title",
      null,
      name,
      h("span.as-group-path", { title: tab.ref?.path ?? "" }, tab.ref?.path ?? ""),
    ),
    h("span.as-grow"),
    isRoot && coll
      ? button({
          label: t("coll.runCollection"),
          icon: "runner",
          onClick: () => S.runGroup?.(coll, coll.path),
        })
      : coll && tab.ref
        ? button({
            label: t("coll.runFolder"),
            icon: "runner",
            onClick: () => (tab.ref ? S.runGroup?.(coll, tab.ref.path) : undefined),
          })
        : null,
    button({
      label: t("dialog.save"),
      icon: "download",
      kind: "desk-btn-primary",
      title: t("url.saveKeys", { keys: keys("Mod+S") }),
      onClick: () => S.save(tab),
    }),
  );
  const pane = requestPane(S, tab);
  pane.el.classList.add("as-group-body");
  return {
    el: h(
      "div.as-group",
      null,
      head,
      h(
        "p.as-group-note",
        null,
        icon("info", 14),
        t(isRoot ? "group.collectionNote" : "group.folderNote"),
      ),
      pane.el,
    ),
    pane,
  };
}
