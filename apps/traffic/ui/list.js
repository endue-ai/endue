// The destinations in words, beside the globe and the same set as it: grouped by owner or by place,
// sorted by rate, total or first seen, each row saying its owner by letters and words, its network and
// place, its rates, total, first seen and connections. Windowed: only the rows in view are elements.
import { h, write } from "./dom.js";

/** The heights the window reckons with, in CSS pixels: a row, a group's header. */
const ROW = 58;
const HEAD = 34;
/** Rows drawn past each end of the view. */
const OVER = 6;
/** How tall the view is reckoned when the page has no layout. */
const TALL = 640;

/** @typedef {import("./view.js").Row} Row */
/** @typedef {{ head: string, title: string, count: number } | { row: Row }} Item */

/**
 * @param {{
 *   doc: Document,
 *   view: import("./view.js").View,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   open: (row: Row) => void,
 * }} deps `open` shows a row's detail
 */
export function mountList({ doc, view, say, open }) {
  const { t } = say;
  const find = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));
  const [box, list] = [find("#list-box"), find("#places")];
  /** @type {Item[]} */
  let items = [];
  /** Where each item starts. @type {number[]} */
  let tops = [];
  /** How tall a row and a group's header are drawn: until measured, as wide rows are. */
  let [tallRow, tallHead] = [ROW, HEAD];
  /** @type {Map<string, HTMLElement>} */
  let shown = new Map();

  /** The group a row is in, and its title. @param {Row} row */
  function groupOf(row) {
    if (view.state.group === "owner")
      return { key: row.ownerKey, title: `${say.letters(row.owner)} · ${say.owner(row.owner)}` };
    const where = row.where && typeof row.where === "object" ? row.where : undefined;
    return where?.country
      ? { key: where.country, title: say.country(where.country) }
      : { key: "", title: t("unplaced") };
  }

  /** @param {Row[]} rows @returns {Item[]} */
  function itemsOf(rows) {
    /** @type {Map<string, { title: string, rows: Row[] }>} */
    const groups = new Map();
    for (const row of rows) {
      const { key, title } = groupOf(row);
      const group = groups.get(key) ?? { title, rows: [] };
      group.rows.push(row);
      groups.set(key, group);
    }
    return [...groups].flatMap(([key, group]) => [
      { head: key, title: group.title, count: group.rows.length },
      ...group.rows.map((row) => ({ row })),
    ]);
  }

  /** What a row says: its title, its owner, network and place, its numbers. @param {Row} row */
  function wordsOf(row) {
    const network = say.network(row.where);
    const rate = (/** @type {number} */ bytes) => say.rate(Math.max(0, bytes));
    return {
      title: row.name ?? row.address,
      desc: [
        say.place(row.where),
        ...(network ? [network] : []),
        ...(row.name ? [row.address] : []),
        say.owner(row.owner),
        t("ports", { count: row.ports.length, ports: row.ports.join(", ") }),
        t("since", { at: say.when(row.firstSeen) }),
        t("connections", { count: row.connections }),
      ].join(" · "),
      meta: [
        t("rates", { sent: rate(row.rateOut), received: rate(row.rateIn) }),
        t("moved", { sent: say.bytes(row.totalOut), received: say.bytes(row.totalIn) }),
      ].join(" · "),
    };
  }

  /** The row each button stands for now. @type {WeakMap<Element, Row>} */
  const rowOf = new WeakMap();
  const space = () => h(doc, "li", { class: "traffic-space", "aria-hidden": "true" });
  const [above, below] = [space(), space()];

  /** A new element for an item. @param {Item} item */
  function make(item) {
    if ("head" in item)
      return h(
        doc,
        "li",
        { class: "desk-list-header" },
        h(doc, "span"),
        h(doc, "span", { class: "desk-list-count" }),
      );
    const part = (/** @type {string} */ name) => h(doc, "div", { class: `desk-list-${name}` });
    const lead = h(doc, "span", { class: "desk-list-lead traffic-letters" });
    const head = h(
      doc,
      "div",
      { class: "traffic-head" },
      part("title"),
      h(doc, "span", { class: "traffic-new" }),
      h(doc, "span", { class: "traffic-learning desk-muted" }),
    );
    const text = h(doc, "div", { class: "desk-list-text" }, head, part("desc"));
    const button = h(
      doc,
      "button",
      { type: "button", class: "desk-row traffic-open" },
      lead,
      text,
      part("meta"),
    );
    const row = () => rowOf.get(button);
    button.addEventListener("click", () => {
      const one = row();
      if (one) open(one);
    });
    button.addEventListener("focus", () => {
      const one = row();
      if (one && view.state.lit !== one.id) view.set({ lit: one.id });
    });
    button.addEventListener("blur", () => {
      if (view.state.lit === row()?.id) view.set({ lit: null });
    });
    return h(doc, "li", { class: "desk-list-row traffic-row" }, button);
  }

  /** Say an item in its element. @param {HTMLElement} el @param {Item} item */
  function fill(el, item) {
    if ("head" in item) {
      write(/** @type {Element} */ (el.firstChild), item.title);
      write(/** @type {Element} */ (el.lastChild), String(item.count));
      return;
    }
    const { row } = item;
    const said = wordsOf(row);
    const button = /** @type {HTMLElement} */ (el.firstChild);
    rowOf.set(button, row);
    el.dataset.id = row.id;
    const lead = /** @type {HTMLElement} */ (button.querySelector(".traffic-letters"));
    lead.dataset.colour = String(row.colour % 8);
    write(lead, say.letters(row.owner));
    write(/** @type {Element} */ (button.querySelector(".desk-list-title")), said.title);
    const word = /** @type {HTMLElement} */ (button.querySelector(".traffic-new"));
    word.hidden = !row.isNew;
    write(word, row.isNew ? t("new") : "");
    const learning = /** @type {HTMLElement} */ (button.querySelector(".traffic-learning"));
    learning.hidden = !row.learning;
    write(learning, row.learning ? t("learning") : "");
    write(/** @type {Element} */ (button.querySelector(".desk-list-desc")), said.desc);
    write(/** @type {Element} */ (button.querySelector(".desk-list-meta")), said.meta);
    if (row.id === view.state.selected) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  }

  /** Put the items in view in the list, and spacers for the rest. */
  function render() {
    const top = box.scrollTop;
    const tall = box.clientHeight || TALL;
    let first = 0;
    while (first < items.length && (tops[first + 1] ?? Number.POSITIVE_INFINITY) <= top) first++;
    let last = first;
    while (last < items.length && (tops[last] ?? 0) < top + tall) last++;
    [first, last] = [Math.max(0, first - OVER), Math.min(items.length, last + OVER)];
    /** @type {Map<string, HTMLElement>} */
    const next = new Map();
    const els = items.slice(first, last).map((item) => {
      const key = "head" in item ? `head ${item.head}` : item.row.id;
      const el = shown.get(key) ?? make(item);
      fill(el, item);
      next.set(key, el);
      return el;
    });
    shown = next;
    const end = tops[items.length] ?? 0;
    above.style.height = `${tops[first] ?? 0}px`;
    below.style.height = `${end - (tops[last] ?? end)}px`;
    const wanted = [above, ...els, below];
    // Only what moved is moved, so the row with the focus keeps it.
    for (const child of [...list.children])
      if (!wanted.includes(/** @type {HTMLElement} */ (child))) child.remove();
    wanted.forEach((el, at) => {
      if (list.children[at] !== el) list.insertBefore(el, list.children[at] ?? null);
    });
  }

  /** Where each item starts, from the heights the rows have now. */
  function place() {
    tops = [0];
    for (const item of items) tops.push((tops.at(-1) ?? 0) + ("head" in item ? tallHead : tallRow));
  }

  /** A narrow list stacks a row's amounts under it: measure a row and a header once they are drawn. */
  function measure() {
    const [row, head] = [".traffic-row", ".desk-list-header"].map(
      (selector) => /** @type {HTMLElement | null} */ (list.querySelector(selector))?.offsetHeight,
    );
    if (!row || (Math.abs(row - tallRow) < 1 && Math.abs((head ?? tallHead) - tallHead) < 1))
      return;
    [tallRow, tallHead] = [row, head || tallHead];
    place();
    render();
  }

  box.addEventListener("scroll", render);
  return {
    /** Show these rows. @param {Row[]} rows */
    show(rows) {
      items = itemsOf(rows);
      place();
      render();
      measure();
    },
    /** Bring a row into view. @param {string} id */
    reveal(id) {
      const at = items.findIndex((item) => "row" in item && item.row.id === id);
      if (at < 0) return;
      const tall = box.clientHeight || TALL;
      const top = tops[at] ?? 0;
      if (top < box.scrollTop || top + tallRow > box.scrollTop + tall)
        box.scrollTop = Math.max(0, top - tall / 3);
      render();
    },
  };
}
