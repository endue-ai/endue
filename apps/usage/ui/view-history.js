// The history: the span's total as a stat, one bar per program, model or project stacked by kind of token, the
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

  /** The span's total as a stat: what it counts, and the number. @param {string} label @param {Node} value */
  const stat = (label, value) =>
    el(
      doc,
      "div",
      { class: "desk-stat" },
      el(doc, "dt", { class: "desk-stat-label" }, label),
      el(doc, "dd", { class: "desk-stat-value" }, value),
    );
  /** The total's estimate, its date in its tooltip. @param {string} text @param {string} date */
  const estimate = (text, date) => {
    const value = number(doc, text, t("money.estimate", { date }));
    value.classList.add("price");
    return value;
  };

  const sessionsTable = createTable(doc, find("sessions"), {
    say,
    price: (row) => price([row.row]),
  });

  /**
   * The key: each kind of token with how many of the span's it was and its share, so a kind too
   * thin to see in the bars (input and output beside the cache's reads) still reads.
   * @param {import("./history.js").Kinds} kinds @param {number} sum @param {string} tip
   */
  function drawLegend(kinds, sum, tip) {
    legend.replaceChildren(
      ...KINDS.map((kind) => {
        const swatch = el(doc, "span", { class: "swatch", "aria-hidden": "true" });
        swatch.style.setProperty("--mark", chart(KIND[kind] ?? "7"));
        const amount = number(doc, say.tokens(kinds[kind]), tip);
        amount.setAttribute("data-key", `kind:${kind}`);
        const share = sum > 0 ? say.percent((kinds[kind] / sum) * 100) : "";
        return el(
          doc,
          "li",
          { "data-kind": kind },
          swatch,
          el(doc, "span", { class: "kind" }, t(`kind.${kind}`)),
          amount,
          share ? el(doc, "span", { class: "share" }, share) : undefined,
        );
      }),
    );
  }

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
     * @param {{ money: Table | undefined, tip: string, now: number }} o `tip` says where tokens
     *   come from; the grid's hours after `now` are still to come
     * @param {import("./spans.js").Span} span
     */
    draw(state, { money, tip, now }, span) {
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
      const all = totals(models);
      const sum = all.total;
      const count = number(doc, say.tokens(sum), tip);
      count.setAttribute("data-key", "total");
      const cost = price(models);
      total.replaceChildren(
        stat(t(`stat.${state.span}`), count),
        (cost && table && stat(t("stat.cost"), estimate(cost, table.date))) || "",
      );
      drawLegend(all.kinds, sum, tip);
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
      figure.replaceChildren(
        grid(doc, cells, {
          day: (day) => say.day(day),
          hour: (at) => say.hour(at),
          tip: (at, tokens) =>
            t("heat.cell", {
              when: `${say.day(at)} ${say.time(at)}`,
              tokens: t("tokens", { count: tokens, tokens: say.tokens(tokens) }),
            }),
          now,
        }),
      );
      figure.setAttribute("aria-label", t("heat.label", { tokens: say.tokens(busiest) }));
      sessionsTable.draw(sessions(mine(usage?.session)), { money: Boolean(money), tip });
    },
    table: sessionsTable,
  };
}
