// The history: the span's total, one bar per program, model or project stacked by kind of token, the
// grid of days and hours, and the sessions' table. With money on, each total has its estimate at
// API prices, labelled with the table's date; a model the table lacks shows tokens alone.
import { chart, grid, KIND, stacked } from "./charts.js";
import { el, number } from "./dom.js";
import { bars, heat, KINDS, only, sessions, totals } from "./history.js";
import { costOf, priceText } from "./money.js";
import { daysOf } from "./spans.js";
import { mark } from "./view.js";
import { createTable } from "./view-table.js";

/**
 * @typedef {import("./history.js").UsageRow} UsageRow
 * @typedef {import("./money.js").Table} Table
 */

/**
 * @param {Document} doc
 * @param {{
 *   say: import("./words.js").Words,
 *   motion: ReturnType<typeof import("./motion.js").createMotion>,
 *   choose: (span: import("./spans.js").SpanName) => void,
 *   group: (by: import("./history.js").Grouping) => void,
 * }} deps
 */
export function createHistory(doc, { say, motion, choose, group }) {
  const { t } = say;
  const find = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const [total, list, legend, figure] = ["total", "bars", "legend", "heat"].map(find);
  /** @type {Table | undefined} */
  let table;

  for (const button of doc.querySelectorAll("#spans [data-span]"))
    button.addEventListener("click", () =>
      choose(/** @type {any} */ (button.getAttribute("data-span"))),
    );
  for (const button of doc.querySelectorAll("#groups [data-group]"))
    button.addEventListener("click", () =>
      group(/** @type {any} */ (button.getAttribute("data-group"))),
    );

  /** The estimate of `rows`, when money is on and every model has a price. @param {UsageRow[]} rows */
  function price(rows) {
    if (!table) return undefined;
    const cost = costOf(rows, table);
    return cost === undefined ? undefined : priceText(cost, table.currency, say.language());
  }
  /** A price as the page shows it, labelled an estimate. @param {string | undefined} text */
  const priced = (text) =>
    text && table
      ? el(
          doc,
          "span",
          { class: "price", "data-tip": t("money.estimate", { date: table.date }) },
          t("money.about", { price: text }),
        )
      : undefined;

  const sessionsTable = createTable(doc, find("sessions"), {
    say,
    price: (row) => price([row.row]),
  });

  legend.replaceChildren(
    ...KINDS.map((kind) => {
      const swatch = el(doc, "span", { class: "swatch", "aria-hidden": "true" });
      swatch.style.setProperty("--mark", chart(KIND[kind] ?? "7"));
      return el(doc, "li", {}, swatch, t(`kind.${kind}`));
    }),
  );

  /** @param {import("./history.js").Grouping} by @param {import("./history.js").Bar} bar */
  function name(by, bar) {
    if (by === "program") return [mark(doc, say, bar.key), say.program(bar.key)];
    if (by === "model") return [bar.agent ? mark(doc, say, bar.agent) : undefined, bar.key];
    const short = bar.key.split(/[\\/]/).filter(Boolean).pop() ?? bar.key;
    return [el(doc, "span", { title: bar.key }, short)];
  }

  return {
    /**
     * @param {import("./app.js").Usage["state"]} state
     * @param {{ money: Table | undefined, tip: string }} o `tip` says where tokens come from
     * @param {import("./spans.js").Span} span
     */
    draw(state, { money, tip }, span) {
      table = money;
      for (const button of doc.querySelectorAll("#spans [data-span]"))
        button.setAttribute(
          "aria-pressed",
          String(button.getAttribute("data-span") === state.span),
        );
      for (const button of doc.querySelectorAll("#groups [data-group]"))
        button.setAttribute(
          "aria-pressed",
          String(button.getAttribute("data-group") === state.grouping),
        );
      const usage = state.usage;
      const mine = (/** @type {UsageRow[] | undefined} */ rows) => only(rows ?? [], state.account);
      const models = mine(usage?.model);
      const sum = totals(models).total;
      const words = t("tokens", { count: sum, tokens: say.tokens(sum) });
      const all = number(doc, words, tip);
      all.setAttribute("data-key", "total");
      total.replaceChildren(all, priced(price(models)) ?? "");
      total.toggleAttribute("data-money", Boolean(money));

      const by = state.grouping;
      const source = by === "project" ? mine(usage?.project) : models;
      const drawn = bars(source, by);
      const longest = drawn[0]?.total ?? 0;
      list.replaceChildren(
        ...drawn.map((bar) => {
          const shape = stacked(doc, bar);
          motion.to(`bar:${by}:${bar.key}`, longest > 0 ? bar.total / longest : 0, (share) =>
            shape.set(share),
          );
          const count = number(doc, say.tokens(bar.total), tip);
          count.setAttribute("data-key", `bar:${bar.key}`);
          const own =
            by === "program"
              ? models.filter((row) => row.agent === bar.key)
              : by === "model"
                ? models.filter((row) => row.model === bar.key)
                : [];
          return el(
            doc,
            "li",
            { class: "bar", "data-bar": bar.key, "data-total": bar.total },
            el(doc, "span", { class: "name" }, ...name(by, bar)),
            shape.root,
            count,
            priced(own.length > 0 ? price(own) : undefined) ?? "",
          );
        }),
      );
      if (drawn.length === 0)
        list.append(el(doc, "li", { class: "desk-muted" }, t("history.empty")));

      const cells = heat(mine(usage?.hour), daysOf(span));
      const busiest = cells.most;
      figure.replaceChildren(grid(doc, cells, (day) => say.day(day)));
      figure.setAttribute("aria-label", t("heat.label", { tokens: say.tokens(busiest) }));
      sessionsTable.draw(sessions(mine(usage?.session)), { money: Boolean(money), tip });
    },
    table: sessionsTable,
  };
}
