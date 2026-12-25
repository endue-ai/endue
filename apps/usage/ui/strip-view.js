// The strip's page: one thin bar per account for its tightest window, with its reset countdown, the
// same window and numbers the main page's account column names.
import { programColour } from "./charts.js";
import { el, number } from "./dom.js";
import { mark } from "./view.js";

/**
 * @param {Document} doc
 * @param {HTMLElement} root the strip's list
 * @param {{ say: import("./words.js").Words }} deps
 */
export function createStripView(doc, root, { say }) {
  const { t } = say;
  /** @type {Array<{ node: Element, row: Element, reset: number, label: string, percent: number, account: string }>} */
  let counting = [];

  /** @param {import("./board.js").Board[]} board */
  function draw(board) {
    counting = [];
    const rows = board.map((one) => {
      const top = one.tightest;
      const row = el(doc, "li", { class: "strip-row", "data-account": one.id });
      const head = el(doc, "span", { class: "strip-name" }, mark(doc, say, one.agent), one.label);
      if (!top || top.percent === undefined) {
        row.append(
          head,
          el(
            doc,
            "span",
            { class: "desk-muted" },
            one.capability.limits ? t("status.notYet") : t("status.noLimits"),
          ),
        );
        return row;
      }
      const fill = el(doc, "span", { class: "strip-fill", "data-mark": "" });
      fill.style.width = `${top.percent}%`;
      fill.style.setProperty("--mark", programColour(one.agent));
      const bar = el(doc, "span", { class: "strip-bar", "aria-hidden": "true" }, fill);
      const percent = number(doc, say.percent(top.percent), say.source(top));
      const facts = el(doc, "span", { class: "strip-facts" }, say.window(top), " ", percent);
      if (top.left !== undefined && top.reset !== undefined) {
        const left = number(
          doc,
          say.length(top.left, true),
          t("tip.reset", {
            source: say.source(top),
            time: say.when(top.reset, top.reset - top.left),
          }),
        );
        left.classList.add("left");
        facts.append(" ", left);
        counting.push({
          node: left,
          row,
          reset: top.reset,
          label: say.window(top),
          percent: top.percent,
          account: one.label,
        });
      }
      row.setAttribute(
        "aria-label",
        t("strip.row", {
          account: one.label,
          window: say.window(top),
          percent: say.percent(top.percent),
        }),
      );
      row.setAttribute("data-percent", String(top.percent));
      row.append(head, bar, facts);
      return row;
    });
    root.replaceChildren(...rows);
  }

  return {
    draw,
    /** @param {number} now */
    tick(now) {
      for (const { node, reset } of counting)
        node.textContent = say.length(Math.max(0, reset - now), true);
    },
    resets: () => counting.map(({ reset }) => reset),
  };
}
