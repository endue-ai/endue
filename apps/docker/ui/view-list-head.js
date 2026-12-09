// What every list renderer shares: the column header over the rows, with a sort button on each
// column that sorts, and the rows and nodes a renderer hands back (the header first).

import { el, empty } from "./dom.js";
import { t } from "./words.js";

/**
 * @typedef {import("./tree.js").RowSpec & { metrics?: Metrics }} Spec
 * @typedef {{ id: string, cpu: HTMLElement, mem: HTMLElement, net: HTMLElement }} Metrics
 * @typedef {import("./query.js").Prefs} Prefs
 * @typedef {{ rows: Spec[], nodes: Node[] }} Drawn
 */

/** Each column: the sort key it sorts by (none: it does not sort) and its name (a message id). */
const COLUMNS = /** @type {Record<string, Array<[string, string]>>} */ ({
  containers: [
    ["", ""],
    ["name", "common.name"],
    ["image", "common.image"],
    ["", "common.ports"],
    ["cpu", "list.col.cpu"],
    ["memory", "list.col.memory"],
    ["", "list.col.net"],
    ["uptime", "common.status"],
  ],
  compose: [
    ["", ""],
    ["", ""],
    ["name", "common.name"],
    ["", "common.status"],
    ["", "common.files"],
  ],
  images: [
    ["name", "common.image"],
    ["", "list.col.id"],
    ["size", "common.size"],
    ["created", "common.created"],
    ["used", "list.col.used"],
  ],
});

/** The message that titles the button of each column that sorts. */
const SORT_BY = /** @type {Record<string, string>} */ ({
  "common.name": "list.sortBy.name",
  "common.image": "list.sortBy.image",
  "list.col.cpu": "list.sortBy.cpu",
  "list.col.memory": "list.sortBy.memory",
  "common.status": "list.sortBy.status",
  "common.size": "list.sortBy.size",
  "common.created": "list.sortBy.created",
  "list.col.used": "list.sortBy.used",
});

/** The column header: a sort button on each column that sorts, the sorted one showing its way. */
function header(
  /** @type {Document} */ doc,
  /** @type {string} */ list,
  /** @type {Prefs} */ prefs,
) {
  const columns = COLUMNS[list];
  if (!columns) return undefined;
  return el(
    doc,
    "div",
    { class: `row head ${list}`, role: "presentation" },
    ...columns.map(([key, id]) => {
      const label = id === "" ? "" : t(id);
      if (key === "") return el(doc, "span", { class: "col" }, label);
      const on = prefs.sort.key === key;
      return el(
        doc,
        "button",
        {
          type: "button",
          class: `desk-btn desk-btn-quiet col sort${on ? " is-sorted" : ""}`,
          "data-sort": key,
          "aria-pressed": on ? "true" : "false",
          title: t(SORT_BY[id] ?? "list.sortBy.name"),
        },
        `${label}${on ? (prefs.sort.desc ? " ↓" : " ↑") : ""}`,
      );
    }),
  );
}

/**
 * The rows of `list` and the nodes to draw: its column header, then the rows.
 * @param {Document} doc @param {string} list @param {Prefs} prefs @param {Spec[]} rows
 * @returns {Drawn}
 */
export const drawn = (doc, list, prefs, rows) => {
  const head = header(doc, list, prefs);
  return { rows, nodes: [...(head ? [head] : []), ...rows.map((r) => r.el)] };
};

/** The row a search that matches nothing shows. */
export const noMatch = (/** @type {Document} */ doc, /** @type {Prefs} */ prefs) =>
  empty(doc, t("list.noMatch", { query: prefs.query.trim() }));
