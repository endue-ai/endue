// The sessions as a table, sorted by use: only the rows in view are in the page, so thousands of
// sessions scroll and sort within a frame. A column's header sorts by it; again, the other way.
import { el } from "./dom.js";
import { COLUMNS, inView, sorted } from "./history.js";

/** A row's height until the page has drawn one to measure. */
const ROW = 40;
/** The table's height in a page that lays nothing out. */
const HEIGHT = 480;

/**
 * @typedef {import("./history.js").SessionRow} SessionRow
 * @typedef {import("./history.js").Column} Column
 */

/**
 * @param {Document} doc
 * @param {HTMLElement} box the table's scrolling box
 * @param {{ say: import("./words.js").Words, price: (row: SessionRow) => string | undefined }} deps
 *   `price` is the session's estimate, when money is on and the model has a price
 */
export function createTable(doc, box, { say, price }) {
  const { t } = say;
  /** @type {SessionRow[]} */
  let rows = [];
  /** @type {Column} */
  let column = "total";
  /** @type {boolean | undefined} */
  let up;
  let money = false;
  let tip = "";
  const table = el(doc, "table", { class: "desk-table" });
  const head = el(doc, "thead");
  const body = el(doc, "tbody");
  table.append(head, body);
  box.replaceChildren(table);

  const names = /** @type {Column[]} */ (Object.keys(COLUMNS));

  function drawHead() {
    const cells = names.map((name) => {
      const order =
        name === column
          ? (up ?? COLUMNS[name] === "text")
            ? "ascending"
            : "descending"
          : undefined;
      const button = el(
        doc,
        "button",
        { type: "button", class: "desk-btn desk-btn-quiet", "data-column": name },
        t(`column.${name}`),
      );
      button.addEventListener("click", () => sortBy(name));
      return el(
        doc,
        "th",
        { scope: "col", "aria-sort": order, "data-numeric": COLUMNS[name] === "number" },
        button,
      );
    });
    if (money) cells.push(el(doc, "th", { scope: "col", "data-numeric": true }, t("column.price")));
    head.replaceChildren(el(doc, "tr", {}, ...cells));
  }

  /** @param {SessionRow} row */
  function line(row) {
    const project = row.branch
      ? t("project.branch", { project: row.project, branch: row.branch })
      : row.project;
    const cells = [
      el(doc, "th", { scope: "row" }, row.title || t("session.untitled")),
      el(doc, "td", { title: row.project }, project),
      el(doc, "td", {}, row.model),
      el(doc, "td", { "data-numeric": true }, say.tokens(row.input)),
      el(doc, "td", { "data-numeric": true }, say.tokens(row.output)),
      el(doc, "td", { "data-numeric": true }, say.percent(row.cache * 100)),
      el(doc, "td", { "data-numeric": true }, say.number(row.side)),
      el(doc, "td", { "data-numeric": true }, say.tokens(row.total)),
    ];
    if (money) cells.push(el(doc, "td", { "data-numeric": true }, price(row) ?? ""));
    return el(doc, "tr", { "data-session": row.id }, ...cells);
  }

  const height = () => box.clientHeight || HEIGHT;
  const rowHeight = () =>
    /** @type {HTMLElement | null} */ (body.querySelector("tr[data-session]"))?.offsetHeight || ROW;

  function drawRows() {
    const size = rowHeight();
    const { first, last } = inView({
      count: rows.length,
      top: box.scrollTop,
      height: height(),
      row: size,
    });
    const gap = (/** @type {number} */ count) => {
      const cell = el(doc, "td", { colspan: names.length + (money ? 1 : 0) });
      const spacer = el(doc, "tr", { class: "gap", "aria-hidden": "true" }, cell);
      spacer.style.height = `${count * size}px`;
      return spacer;
    };
    body.replaceChildren(
      ...(first > 0 ? [gap(first)] : []),
      ...rows.slice(first, last).map(line),
      ...(last < rows.length ? [gap(rows.length - last)] : []),
    );
    table.setAttribute("aria-rowcount", String(rows.length + 1));
  }

  /** @param {Column} name */
  function sortBy(name) {
    if (column === name) up = !(up ?? COLUMNS[name] === "text");
    else [column, up] = [name, undefined];
    rows = sorted(rows, column, up);
    drawHead();
    drawRows();
    head.querySelector(`[data-column="${name}"]`)?.closest("th")?.querySelector("button")?.focus();
  }

  box.addEventListener("scroll", drawRows);
  return {
    /** @param {SessionRow[]} next @param {{ money: boolean, tip: string }} o */
    draw(next, o) {
      [money, tip] = [o.money, o.tip];
      box.setAttribute("data-tip", tip);
      rows = sorted(next, column, up);
      drawHead();
      drawRows();
    },
    sortBy,
    /** The rows in their order now. */
    rows: () => rows,
  };
}
