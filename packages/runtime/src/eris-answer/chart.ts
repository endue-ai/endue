/**
 * A chart in her answer (ADR 0887): drawn by `<desk-universal-view>`, read against its value axis,
 * and pressed: the x position the person picks is kept with the answer, so Eris hears it with the
 * next line ("why did it go up here?"). The x the answer is about stands out until another is
 * pointed at (ADR 0894). Its unit stands over its axis; under it stand where the numbers are from
 * and a button that shows the same values as a table, which can be selected and copied. A chart
 * whose values change is the same chart, so its marks glide: her words still coming, a change to
 * the part, and the answer's sliders and steppers, which its formulas follow (ADR 0889).
 */
import type { UniversalData } from "@endue-ai/bridge";
import { type DeskUniversalPointDetail, defineElements } from "@endue-ai/ui/elements";
import { attr, h } from "../shell/dom";
import { icon } from "../shell/icons";
import type { Did } from "./answers";
import type { Block, Chart } from "./blocks";
import { chartTable, isPicked, litAt } from "./chart-values";
import type { Hooks } from "./render";
import { hasFormula, solidChart } from "./resolve";
import { standing } from "./standing";

type Table = Extract<Block, { type: "table" }>;

/** Each chart on screen by its element, for a change to it. */
const charts = new WeakMap<Element, (block: Chart, did: Did) => void>();

/** Draw `block` in the chart `el` is, its marks gliding; false when `el` is no chart. */
export function redrawChart(el: Element, block: Chart, did: Did): boolean {
  const draw = charts.get(el);
  draw?.(block, did);
  return !!draw;
}

/** The chart with its foot: where its values are from, and the button to them as a table. */
export function chartPart(
  first: Chart,
  did: Did,
  hooks: Hooks,
  part: string,
  table: (block: Table) => HTMLElement,
): HTMLElement {
  defineElements();
  const view = document.createElement("desk-universal-view") as HTMLElement & {
    view: unknown;
    data: UniversalData | null;
    point: number | null;
  };
  view.setAttribute("locale", hooks.locale);
  view.setAttribute("state", "ready");
  view.addEventListener("desk-point", (event) => {
    const { index, words } = (event as CustomEvent<DeskUniversalPointDetail>).detail;
    hooks.did(part, index === null ? null : { at: index, words: words ?? "" });
  });
  const note = h("span", { class: "desk-source" });
  const turn = h(
    "button",
    {
      class: "icon-button desk-figure-switch",
      type: "button",
      "aria-label": hooks.words.table,
      "aria-pressed": "false",
      title: hooks.words.table,
      onClick: () => {
        const asTable = !view.hidden;
        turn.setAttribute("aria-pressed", String(asTable));
        view.hidden = asTable;
        values.hidden = !asTable;
      },
    },
    icon("table", 16),
  );
  let block = first;
  let values: HTMLElement = h("div", { hidden: true });

  /** The values as they stand now, over where the sliders and steppers are. */
  const follow = () => {
    const env = hooks.vars?.env() ?? {};
    const entries = solidChart(block, env).entries;
    const lit = litAt(block, hooks.locale, env);
    attr(view, "highlight", lit === undefined ? null : String(lit));
    view.data = { entries: entries.map((entry, i) => ({ id: `p${i + 1}`, ...entry })) };
    const next = table(chartTable(block, hooks.words.value, hooks.locale, env));
    next.hidden = values.hidden;
    values.replaceWith(next);
    values = next;
  };
  const draw = (now: Chart, kept: Did) => {
    block = now;
    attr(view, "unit", block.unit ?? null);
    if (el.dataset.chart !== block.kind) {
      view.view = { type: "chart", options: { chart: block.kind } };
      el.dataset.chart = block.kind;
    }
    follow();
    const picked = kept[part];
    const at = isPicked(picked) ? picked.at : null;
    if (view.point !== at) view.point = at;
    // The unit stands over the chart's axis; a sparkline has none, so its foot says it.
    const unit = block.kind === "sparkline" ? block.unit : undefined;
    note.textContent = [unit, block.source].filter(Boolean).join(" · ");
  };
  const foot = h("figcaption", { class: "desk-figure-foot" }, note, turn);
  const el = h("figure", { class: "desk-figure" }, view, values, foot);
  draw(block, did);
  charts.set(el, draw);
  const off = hooks.vars?.on(() => {
    if (!standing(el)) off?.();
    else if (hasFormula(block)) follow();
  });
  return el;
}
