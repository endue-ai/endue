// The list: a table whose rows are there only while they are in view. A row keeps its element while it
// stays in view, so a press that a new sample falls into is not lost.
import { h, write } from "./dom.js";
import { markOf } from "./marks.js";
import { arrange, COLUMNS, sorted } from "./model.js";

/** A row's height, and how many are there above and below the ones in view. */
const ROW = 36;
const SPARE = 4;

/** Columns whose highest value is the one to see first. */
const DOWN_FIRST = new Set(["cpu", "memory"]);

/** @typedef {import("./model.js").Row} Row */
/** @typedef {{ row: Row, group?: undefined } | { row?: undefined, group: string, count: number }} Item */

/**
 * @param {{
 *   doc: Document,
 *   app: Pick<ReturnType<typeof import("./app.js").createPorts>, "state" | "select">,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   clock: { now(): number },
 * }} deps
 */
export function mountList({ doc, app, say, clock }) {
  const find = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));
  const [list, head, rows, all] = [find("#list"), find("#head"), find("#rows"), find("#all")];
  const { state } = app;
  const order = {
    by: "port",
    down: false,
    group: /** @type {"none" | "project" | "owner"} */ ("none"),
  };
  /** Every row and heading, top to bottom. @type {Item[]} */
  let items = [];
  /** The elements in view, by what they show. @type {Map<string, HTMLElement>} */
  let held = new Map();
  /** The row the keys are on. @type {string | null} */
  let current = null;

  const heads = COLUMNS.map((column) => {
    const button = h(doc, "button", { type: "button", class: "desk-btn desk-btn-quiet" });
    button.addEventListener("click", () => {
      order.down = order.by === column ? !order.down : DOWN_FIRST.has(column);
      order.by = column;
      show();
    });
    const cell = h(doc, "div", { role: "columnheader", "data-column": column }, button);
    head.append(cell);
    return { column, cell, button };
  });

  /** What each cell of a row says. @param {Row} row @returns {Record<string, string>} */
  const cells = (row) => ({
    ...{ port: String(row.port), protocol: row.protocol, reach: say.reach(row.reach) },
    ...{ process: say.process(row), pid: String(row.pid ?? ""), owner: say.owner(row.owner) },
    project: row.project ? say.project(row.project) : "",
    ...{ age: say.age(row, clock.now()), cpu: say.cpu(row.cpu), memory: say.memory(row.memory) },
    command: row.command,
  });

  function makeRow(/** @type {Row} */ row) {
    const el = h(doc, "div", { role: "row", id: `row ${row.id}`.replace(/\s/g, "-") });
    el.dataset.id = row.id;
    el.dataset.reach = row.reach;
    for (const column of COLUMNS) {
      const text = h(doc, "span");
      const cell = h(doc, "div", { role: "gridcell", "data-column": column }, text);
      if (column === "owner") cell.prepend(markOf(doc, row.owner.kind, Boolean(row.left)));
      if (column === "process" && row.left)
        cell.append(h(doc, "span", { class: "desk-badge" }, say.t("left.title")));
      el.append(cell);
    }
    return el;
  }

  function fillRow(/** @type {HTMLElement} */ el, /** @type {Row} */ row) {
    el.setAttribute("aria-label", say.row(row, clock.now()));
    el.setAttribute("aria-selected", String(row.id === state.selected));
    el.toggleAttribute("data-current", row.id === current);
    const texts = cells(row);
    for (const cell of el.children) {
      const { column = "" } = /** @type {HTMLElement} */ (cell).dataset;
      const text = /** @type {Element} */ (cell.querySelector("span"));
      write(text, texts[column] ?? "");
      if (column === "command") text.setAttribute("title", texts.command ?? "");
    }
  }

  /** The element of an item: the one in view already, or a new one. */
  function elementOf(/** @type {Item} */ item, /** @type {number} */ at) {
    const { row } = item;
    // A row that gains or loses an owner or is left behind looks another way, and is made anew.
    const key = row ? `${row.id} ${row.owner.kind} ${Boolean(row.left)}` : `group ${item.group}`;
    const el =
      held.get(key) ?? (row ? makeRow(row) : h(doc, "div", { role: "row", class: "group" }));
    if (row) fillRow(el, row);
    else write(el, say.t("groupTitle", { name: item.group, count: item.count }));
    el.setAttribute("aria-rowindex", String(at + 2));
    el.style.top = `${at * ROW}px`;
    return { key, el };
  }

  /** Put the rows in view in their places. */
  function draw() {
    const room = Math.ceil(rows.clientHeight / ROW);
    const top = Math.floor(rows.scrollTop / ROW);
    const first = Math.max(0, Math.min(top, items.length - room) - SPARE);
    const inView = items.slice(first, first + room + 2 * SPARE);
    const next = new Map();
    for (const [at, item] of inView.entries()) {
      const { key, el } = elementOf(item, first + at);
      next.set(key, el);
    }
    for (const [key, el] of held) if (next.get(key) !== el) el.remove();
    held = next;
    let at = all.firstElementChild;
    for (const el of held.values()) {
      if (el === at) at = at.nextElementSibling;
      else all.insertBefore(el, at);
    }
    const focused = current === null ? undefined : `row ${current}`.replace(/\s/g, "-");
    if (focused && doc.getElementById(focused)) list.setAttribute("aria-activedescendant", focused);
    else list.removeAttribute("aria-activedescendant");
  }

  /** Show what the app holds now. */
  function show() {
    items = /** @type {Item[]} */ (arrange(sorted(state.shown, order, say), order.group, say));
    all.style.height = `${items.length * ROW}px`;
    list.setAttribute("aria-rowcount", String(items.length + 1));
    list.setAttribute("aria-colcount", String(COLUMNS.length));
    for (const { column, cell, button } of heads) {
      write(button, say.t(`column.${column}`));
      const sort = order.by !== column ? "none" : order.down ? "descending" : "ascending";
      cell.setAttribute("aria-sort", sort);
    }
    if (!state.shown.some(({ id }) => id === current)) current = null;
    draw();
  }

  /** Go to a row by keyboard, with it in view. */
  function go(/** @type {number} */ to) {
    const own = items.flatMap((item, at) => (item.row ? [{ at, id: item.row.id }] : []));
    const here = own.findIndex(({ id }) => id === current);
    const next = own[Math.max(0, Math.min(own.length - 1, here + to))];
    if (!next) return;
    current = next.id;
    const [top, bottom] = [next.at * ROW, (next.at + 1) * ROW];
    if (top < rows.scrollTop) rows.scrollTop = top;
    if (bottom > rows.scrollTop + rows.clientHeight) rows.scrollTop = bottom - rows.clientHeight;
    draw();
  }

  const page = () => Math.max(1, Math.floor(rows.clientHeight / ROW) - 1);
  /** How many rows each key goes. @type {Record<string, () => number>} */
  const steps = {
    ...{ ArrowDown: () => 1, ArrowUp: () => -1, PageDown: page, PageUp: () => -page() },
    ...{ Home: () => Number.NEGATIVE_INFINITY, End: () => Number.POSITIVE_INFINITY },
  };
  list.addEventListener("keydown", (event) => {
    if (event.target !== list || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Enter" || event.key === " ") app.select(current);
    else if (steps[event.key]) go(steps[event.key]?.() ?? 0);
    else return;
    event.preventDefault();
  });
  list.addEventListener("focus", () => {
    if (current === null) go(1);
  });
  rows.addEventListener("scroll", draw);
  rows.addEventListener("click", (event) => {
    const row = /** @type {Element} */ (event.target).closest("[data-id]");
    if (!row) return;
    current = /** @type {HTMLElement} */ (row).dataset.id ?? null;
    app.select(current);
  });
  const Observer = doc.defaultView?.ResizeObserver;
  const observer = Observer && new Observer(draw);
  observer?.observe(rows);

  return {
    show,
    /** There is nothing to show. */
    clear() {
      items = [];
      draw();
    },
    /** Group the rows. @param {"none" | "project" | "owner"} group */
    group(group) {
      order.group = group;
      show();
    },
    /** The order the rows are in, to be kept. */
    order,
    focus: () => list.focus(),
    /** The language is another. */
    restyle() {
      for (const el of held.values()) el.remove();
      held = new Map();
    },
    close: () => observer?.disconnect(),
  };
}
