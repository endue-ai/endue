/**
 * Her answer's parts drawn (ADR 0875): one renderer for every tier, so a quick answer and a
 * composed one look like one family. Each part is a small component of the kit's tokens: a lead
 * sentence, prose, a number with its label, a row of numbers, label and value rows, a list, a
 * table, a chart (`chart.ts`), a timeline of spans, a progress bar and side-by-side options. The
 * parts the person acts in (a checklist, steps, choices, buttons, tabs) are `live.ts`'s, a slider
 * and a stepper `controls.ts`'s; a part that reads a formula is drawn again when one of those
 * moves (ADR 0889). What a brain wrote is only ever text: no markup, nothing runs.
 */
import { inline, prose } from "../eris/prose";
import { h } from "../shell/dom";
import { icon } from "../shell/icons";
import type { Did } from "./answers";
import { type Block, minutesOf, type Stat, type Value } from "./blocks";
import { chartPart } from "./chart";
import { controlPart } from "./controls";
import { liveBlock } from "./live";
import { hasFormula, resolveBlock, type Vars, varsOf } from "./resolve";
import { standing } from "./standing";
import "./sheets";

export interface AnswerWords {
  prev: string;
  next: string;
  /** "{n} / {m}" */
  stepOf: string;
  best: string;
  up: string;
  down: string;
  flat: string;
  /** A chart's switch to its values as a table, and the table's column of values. */
  table: string;
  value: string;
  /** A stepper's two buttons. */
  less: string;
  more: string;
}

export interface Hooks {
  words: AnswerWords;
  locale: string;
  /** The person did something in part `part`; null takes it back. */
  did(part: string, value: Did[string] | null): void;
  /** The person sends `line` to Eris with a press. */
  say(line: string): void;
  /** The answer's sliders and steppers by name, for this drawing; `renderBlocks` makes them. */
  vars?: Vars;
}

const valueText = (value: Value, locale: string) =>
  typeof value === "number" ? new Intl.NumberFormat(locale).format(value) : value;

/** How many characters a tile's number has room for at full size, by how many tiles share a row. */
const ROOM = [0, 14, 12, 8, 7];

/** What a number takes on its line: itself and its unit. */
const lengthOf = (stat: Stat, locale: string) =>
  valueText(stat.value, locale).length + (stat.unit?.length ?? 0);

function statOf(stat: Stat, hooks: Hooks, tile = false): HTMLElement {
  const trend = stat.trend
    ? h(
        "span",
        {
          class: "desk-trend",
          "data-trend": stat.trend,
          role: "img",
          "aria-label": hooks.words[stat.trend],
          title: hooks.words[stat.trend],
        },
        icon(stat.trend === "flat" ? "minus" : "arrow-up", 14),
      )
    : null;
  // Large, a number has room for its trend beside it; in a tile the trend stands by the name.
  return h(
    "div",
    { class: tile ? "desk-number desk-well" : "desk-number" },
    h(
      "div",
      { class: "desk-number-head" },
      h("span", { class: "desk-number-label" }, stat.label),
      tile && trend,
    ),
    h(
      "span",
      { class: "desk-number-value" },
      valueText(stat.value, hooks.locale),
      stat.unit ? h("span", { class: "desk-unit" }, stat.unit) : null,
      !tile && trend,
    ),
    stat.note ? h("span", { class: "desk-number-note" }, stat.note) : null,
  );
}

/** Numbers side by side, all of one size: the longest says how large they may be. */
function statsOf(items: Stat[], hooks: Hooks): HTMLElement {
  const longest = Math.max(...items.map((stat) => lengthOf(stat, hooks.locale)));
  const over = longest - (ROOM[items.length] ?? 0);
  return h(
    "div",
    {
      class: "desk-numbers",
      "data-long": over > 4 ? "more" : over > 0 ? "" : undefined,
      // Two in a row in a narrow place have room for these at the size under.
      "data-digits": longest > 8 ? "" : undefined,
    },
    ...items.map((stat) => statOf(stat, hooks, true)),
  );
}

function tableOf(block: Extract<Block, { type: "table" }>, locale: string): HTMLElement {
  // A column whose cells are all numbers stands at the end of its cells, its name too.
  const numbers = block.columns.map((_, i) => {
    const cells = block.rows.map((row) => row[i]).filter((cell) => cell != null && cell !== "");
    return cells.length > 0 && cells.every((cell) => typeof cell === "number");
  });
  const head = h(
    "tr",
    {},
    ...block.columns.map((name, i) =>
      h("th", { scope: "col", ...(numbers[i] ? { "data-number": "" } : {}) }, name),
    ),
  );
  const rows = block.rows.map((row) =>
    h(
      "tr",
      {},
      ...block.columns.map((_, i) => {
        const cell = row[i];
        const number = typeof cell === "number";
        return h(
          "td",
          number ? { "data-number": "" } : {},
          cell == null ? "" : valueText(cell, locale),
        );
      }),
    ),
  );
  return h(
    "div",
    { class: "desk-answer-table" },
    h("table", { class: "desk-table" }, h("thead", {}, head), h("tbody", {}, ...rows)),
  );
}

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const DAY = 24 * 60;

/** Spans on one track from the first hour to the last, hours marked under it. */
function timelineOf(block: Extract<Block, { type: "timeline" }>): HTMLElement {
  const spans = block.items.map((s) => {
    const start = minutesOf(s.start) ?? 0;
    const end = s.end ? (minutesOf(s.end) ?? start) : start;
    return { ...s, from: start, to: Math.max(end, start) };
  });
  const first = Math.floor(Math.min(...spans.map((s) => s.from)) / 60) * 60;
  // A moment on the last hour gets one more, for its name to stand in, up to the day's end.
  const ends = spans.map((s) => (s.to > s.from ? s.to : Math.min(s.from + 1, DAY)));
  const last = Math.max(first + 60, Math.ceil(Math.max(...ends) / 60) * 60);
  const at = (m: number) => `${(((m - first) / (last - first)) * 100).toFixed(2)}%`;
  /** A moment has no width of its own: its name takes the room up to what comes next. */
  const until = (from: number) =>
    Math.min(last, ...spans.map((s) => s.from).filter((other) => other > from));
  const hours: number[] = [];
  const step = last - first > 8 * 60 ? 120 : 60;
  for (let m = first; m <= last; m += step) hours.push(m);
  const lines = hours
    .filter((m) => m > first && m < last)
    .map((m) => h("span", { class: "desk-day-line", style: { left: at(m) } }));
  const items = spans.map((s) => {
    const span = `${clock(s.from)}${s.to > s.from ? `–${clock(s.to)}` : ""}`;
    return h(
      "div",
      {
        class: "desk-span",
        role: "listitem",
        "data-kind": s.to > s.from ? (s.kind ?? "busy") : "mark",
        "aria-label": `${span} ${s.title}`,
        title: `${span} ${s.title}`,
        style: {
          left: at(s.from),
          width: `calc(${at(s.to > s.from ? s.to : until(s.from))} - ${at(s.from)})`,
        },
      },
      h("span", { class: "desk-span-title" }, s.title),
    );
  });
  const track = h(
    "div",
    { class: "desk-day-track" },
    h("div", { class: "desk-day-lane", "aria-hidden": "true" }, ...lines),
    h("div", { class: "desk-day-lane", role: "list" }, ...items),
  );
  return h(
    "div",
    { class: "desk-day" },
    track,
    h(
      "div",
      { class: "desk-day-hours", "aria-hidden": "true" },
      ...hours.map((m) =>
        h(
          "span",
          // The first and the last hour stand within the track's ends.
          {
            class: "desk-day-hour",
            "data-at": m === first ? "start" : m === last ? "end" : undefined,
            style: { left: at(m) },
          },
          clock(m),
        ),
      ),
    ),
  );
}

function progressOf(block: Extract<Block, { type: "progress" }>, locale: string): HTMLElement {
  const share = Math.max(0, Math.min(1, Number(block.value) / Number(block.max)));
  const of = `/ ${valueText(block.max, locale)}${block.unit ? ` ${block.unit}` : ""}`;
  return h(
    "div",
    { class: "desk-meter" },
    h(
      "div",
      { class: "desk-meter-head" },
      h("span", { class: "desk-meter-label" }, block.label),
      h(
        "span",
        { class: "desk-meter-value" },
        valueText(block.value, locale),
        h("span", { class: "desk-unit" }, ` ${of}`),
      ),
    ),
    h(
      "div",
      {
        class: "desk-meter-track",
        role: "progressbar",
        "aria-valuemin": "0",
        "aria-valuemax": String(block.max),
        "aria-valuenow": String(block.value),
        "aria-label": block.label,
      },
      h("div", { class: "desk-meter-fill", style: { width: `${(share * 100).toFixed(1)}%` } }),
    ),
  );
}

function compareOf(block: Extract<Block, { type: "compare" }>, hooks: Hooks): HTMLElement {
  return h(
    "div",
    { class: "desk-options" },
    ...block.items.map((item) =>
      h(
        "section",
        { class: "desk-option desk-well", ...(item.best ? { "data-best": "" } : {}) },
        h(
          "div",
          { class: "desk-option-head" },
          h("h4", { class: "desk-option-title" }, item.title),
          item.best ? h("span", { class: "desk-option-best" }, hooks.words.best) : null,
        ),
        h(
          "ul",
          { class: "desk-option-points" },
          ...item.points.map((p) => h("li", {}, ...inline(document, p))),
        ),
      ),
    ),
  );
}

/** One part, as its element; `part` names it for what the person does in it. */
export function blockOf(block: Block, did: Did, hooks: Hooks, part: string): HTMLElement {
  switch (block.type) {
    case "lead":
      return h("p", { class: "desk-lead" }, ...inline(document, block.text));
    case "text":
      return h("div", { class: "desk-answer-text eris-prose" }, ...prose(document, block.text));
    case "stat":
      return statOf(block, hooks);
    case "stats":
      return statsOf(block.items, hooks);
    case "rows":
      return h(
        "dl",
        { class: "desk-facts" },
        ...block.items.map((r) =>
          h(
            "div",
            { class: "desk-fact" },
            h("dt", {}, r.label),
            h(
              "dd",
              typeof r.value === "number" ? { "data-number": "" } : {},
              valueText(r.value, hooks.locale),
            ),
          ),
        ),
      );
    case "list":
      return h(
        block.ordered ? "ol" : "ul",
        { class: "desk-points" },
        ...block.items.map((i) => h("li", {}, ...inline(document, i))),
      );
    case "table":
      return tableOf(block, hooks.locale);
    case "chart":
      return chartPart(block, did, hooks, part, (values) => tableOf(values, hooks.locale));
    case "slider":
    case "stepper":
      return controlPart(block, did, hooks, hooks.vars ?? varsOf([block], did), part);
    case "timeline":
      return timelineOf(block);
    case "progress":
      return progressOf(block, hooks.locale);
    case "compare":
      return compareOf(block, hooks);
    default:
      return liveBlock(block, did, hooks, part, renderBlocks);
  }
}

/**
 * One part in its place. A part that reads a formula is drawn from its numbers as they stand and
 * again when a slider or a stepper moves. A chart follows inside its own element and tabs leave
 * it to the parts they hold, so a pick, a switch and the tab shown stay; a part whose element has
 * left the answer (a tab not shown, `standing.ts`) stops listening.
 */
export function renderPart(
  block: Block,
  did: Did,
  hooks: Hooks,
  vars: Vars,
  part: string,
): HTMLElement {
  const own = block.type === "chart" || block.type === "tabs";
  const draw = () => {
    const el = blockOf(own ? block : resolveBlock(block, vars.env()), did, hooks, part);
    el.dataset.part = block.type;
    return el;
  };
  let el = draw();
  if (own || !hasFormula(block)) return el;
  const off = vars.on(() => {
    if (!standing(el)) return void off();
    const next = draw();
    el.replaceWith(next);
    el = next;
  });
  return el;
}

/** The parts of an answer, in order; the first call of a drawing names its sliders and steppers. */
export function renderBlocks(
  blocks: readonly Block[],
  did: Did,
  hooks: Hooks,
  at = "",
): HTMLElement[] {
  const vars = hooks.vars ?? varsOf(blocks, did);
  const live = hooks.vars ? hooks : { ...hooks, vars };
  return blocks.map((block, i) => renderPart(block, did, live, vars, `${at}${i}`));
}
