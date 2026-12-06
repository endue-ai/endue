// What every list renderer shares: the column header over the rows, with a sort button on each
// column that sorts, and the rows and nodes a renderer hands back (the header first).

import { el, empty } from "./dom.js";

/**
 * @typedef {import("./tree.js").RowSpec & { metrics?: Metrics }} Spec
 * @typedef {{ id: string, cpu: HTMLElement, mem: HTMLElement, net: HTMLElement }} Metrics
 * @typedef {import("./query.js").Prefs} Prefs
 * @typedef {{ rows: Spec[], nodes: Node[] }} Drawn
 */

const COLUMNS = /** @type {Record<string, Array<[string, string]>>} */ ({
  containers: [
    ["", ""],
    ["name", "Name"],
    ["image", "Image"],
    ["", "Ports"],
    ["cpu", "CPU"],
    ["memory", "Memory"],
    ["", "Net"],
    ["uptime", "Status"],
  ],
  compose: [
    ["", ""],
    ["", ""],
    ["name", "Name"],
    ["", "Status"],
    ["", "Files"],
  ],
  images: [
    ["name", "Image"],
    ["", "Id"],
    ["size", "Size"],
    ["created", "Created"],
    ["used", "Used by"],
  ],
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
    ...columns.map(([key, label]) => {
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
          title: `Sort by ${label.toLowerCase()}`,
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
  empty(doc, `Nothing matches “${prefs.query.trim()}”. Esc clears the search.`);
