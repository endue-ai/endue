// The cell's menu (f in the grid, the context menu key or a right click): the quick filters for its
// value, then what can be done with its column (sort by it next, hide, pin, fit, show a hidden one,
// reset), on a result that can change with its rows (duplicate, fill down: PG-43), and a foreign
// key's ways (PG-41): to the row a key cell points at, to the rows that point at this one. It scrolls
// when the page is too short for it.
// A <desk-menu>, so arrows, Enter and Escape work in it; the grid gets its focus back when it closes.

import { el } from "../dom.js";
import { t } from "../strings/index.js";
import { menuLabel, OPS, WITH_VALUE } from "./filters.js";

/**
 * @typedef {HTMLElement & { open?: boolean, show?(anchor: HTMLElement): void, close?(): void }} Menu
 *   A <desk-menu>; a plain element where it is not defined (the unit tests' jsdom).
 * @typedef {{
 *   value: string | null, numeric: boolean, pinned: boolean, sortable: boolean, hidden: number,
 *   editable?: boolean, link?: boolean, referenced?: boolean,
 * }} Of
 *   `link`: the cell is a foreign key's; `referenced`: keys point at the result's table.
 * @typedef {{ filter(op: string): void, column(action: string): void, closed(): void }} MenuActs
 */

/** An item's role is set here: the menu sets it only once its slot has changed. */
const ITEM = { role: "menuitem", tabindex: "-1" };

/** Each action and the message that names it. */
const COLUMN = /** @type {[string, string][]} */ ([
  ["addSort", "grid.menu.addSort"],
  ["hide", "grid.menu.hide"],
  ["pin", "grid.menu.pin"],
  ["fit", "grid.menu.fit"],
  ["showColumns", "grid.menu.showColumns"],
  ["reset", "grid.menu.reset"],
]);
const ROWS = /** @type {[string, string][]} */ ([
  ["duplicateRows", "grid.menu.duplicateRows"],
  ["fillDown", "grid.menu.fillDown"],
]);
const FOLLOW = /** @type {[string, string]} */ (["followKey", "grid.menu.followKey"]);
const REFERENCING = /** @type {[string, string]} */ ([
  "referencingRows",
  "grid.menu.referencingRows",
]);

/**
 * @param {Document} doc
 * @param {HTMLElement} home Where the menu lives in the page.
 * @param {MenuActs} acts
 */
export function createCellMenu(doc, home, acts) {
  const menu = /** @type {Menu} */ (
    el(doc, "desk-menu", { class: "grid-menu", label: t("grid.menu.cell") })
  );
  if (!menu.show) menu.hidden = true;
  home.append(menu);
  menu.addEventListener("desk-select", (event) => {
    const item = /** @type {CustomEvent<{ item: HTMLElement }>} */ (event).detail.item;
    if (item.dataset.filter) acts.filter(item.dataset.filter);
    else if (item.dataset.column) acts.column(item.dataset.column);
    else if (item.dataset.row) acts.column(item.dataset.row);
    else if (item.dataset.link) acts.column(item.dataset.link);
    if (!menu.show) menu.hidden = true;
  });
  menu.addEventListener("close", () => acts.closed());

  return {
    /**
     * Open by a cell, or at a point (a right click).
     * @param {HTMLElement} anchor
     * @param {Of} of
     * @param {{ x: number, y: number }} [at]
     */
    open(anchor, of, at) {
      const items = OPS.map((op) => {
        const off = WITH_VALUE.has(op) && of.value === null;
        return el(
          doc,
          "div",
          { ...ITEM, "data-filter": op, ...(off ? { "aria-disabled": "true" } : {}) },
          menuLabel(op, of.value, of.numeric),
        );
      });
      const column = COLUMN.filter(
        ([action]) =>
          (of.sortable || action !== "addSort") && (action !== "showColumns" || of.hidden > 0),
      ).map(([action, message]) =>
        el(
          doc,
          "div",
          { ...ITEM, "data-column": action },
          t(action === "pin" && of.pinned ? "grid.menu.unpin" : message),
        ),
      );
      const rows = of.editable
        ? [
            el(doc, "div", { role: "separator" }),
            ...ROWS.map(([action, message]) =>
              el(doc, "div", { ...ITEM, "data-row": action }, t(message)),
            ),
          ]
        : [];
      const ways = [of.link ? FOLLOW : null, of.referenced ? REFERENCING : null].flatMap((way) =>
        way ? [el(doc, "div", { ...ITEM, "data-link": way[0] }, t(way[1]))] : [],
      );
      const links = ways.length ? [el(doc, "div", { role: "separator" }), ...ways] : [];
      const parts = [...items, el(doc, "div", { role: "separator" }), ...column, ...rows, ...links];
      menu.replaceChildren(...parts);
      if (menu.show) menu.show(anchor);
      else menu.hidden = false;
      if (at) {
        menu.style.left = `${at.x}px`;
        menu.style.top = `${at.y}px`;
      }
      const page = doc.documentElement;
      const box = menu.getBoundingClientRect();
      if (box.bottom > page.clientHeight && page.clientHeight > 0)
        menu.style.top = `${Math.max(4, page.clientHeight - box.height - 4)}px`;
      if (box.right > page.clientWidth && page.clientWidth > 0)
        menu.style.left = `${Math.max(4, page.clientWidth - box.width - 4)}px`;
    },
  };
}
