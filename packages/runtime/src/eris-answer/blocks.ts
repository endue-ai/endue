/**
 * Her answer's parts (ADR 0875): what an answer on the desk is made of, checked with a reason a
 * brain can act on. A quick answer is a template's few parts (`templates.ts`) or the parts her own
 * words make (`auto.ts`); a detailed one is composed from these parts directly. One renderer draws
 * them all (`render.ts`), so every tier looks the same. A slider or a stepper names a number the
 * person changes, and a value may be a formula over those names (ADR 0889, `formula.ts`). Pure.
 */
import type { ChartKind } from "@endue-ai/bridge";
import { isFormula } from "./formula";
import {
  isObject,
  listOf,
  MOST,
  needed,
  number,
  type Obj,
  objectAt,
  optional,
  words,
} from "./read";
import { checkVars, controlOf, eachOf, formulaAt, lineOf, numOf } from "./vars-read";

export { isObject, listOf, MOST, words };

const KINDS: readonly ChartKind[] = ["bar", "line", "sparkline"];
const TRENDS = ["up", "down", "flat"] as const;
const SPANS = ["busy", "free", "mark"] as const;

export type Value = string | number;
export type Cell = string | number | null;
/** A number, or a formula that makes one from the answer's sliders and steppers ("=a * b"). */
export type Num = number | string;
export type Trend = (typeof TRENDS)[number];
export type SpanKind = (typeof SPANS)[number];

export interface Stat {
  label: string;
  value: Value;
  unit?: string;
  note?: string;
  trend?: Trend;
}
export interface Pair {
  label: string;
  value: Value;
}
export interface ChartEntry {
  title?: string;
  start?: string;
  group?: string;
  value: Num;
}
/** A number the person changes, by the name formulas read it under. */
export interface Control {
  name: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
}
/** The range a chart draws its lines over: `name` runs from `from` to `to` in `step`s. */
export interface Each {
  name: string;
  from: Num;
  to: Num;
  step?: Num;
  unit?: string;
}
/** One line over a chart's range: a formula over the range's name and the answer's. */
export interface Line {
  group?: string;
  value: string;
}
export interface Chart {
  type: "chart";
  kind: ChartKind;
  entries: ChartEntry[];
  each?: Each;
  lines?: Line[];
  unit?: string;
  source?: string;
  /** The x the answer is about, by the name or the time an entry gives it. */
  highlight?: string;
}
export interface Span {
  title: string;
  start: string;
  end?: string;
  kind?: SpanKind;
}

export type Block =
  | { type: "lead"; text: string }
  | { type: "text"; text: string }
  | ({ type: "stat" } & Stat)
  | { type: "stats"; items: Stat[] }
  | { type: "rows"; items: Pair[] }
  | { type: "list"; items: string[]; ordered?: boolean }
  | { type: "checklist"; items: Array<{ text: string; done?: boolean }> }
  | { type: "steps"; items: Array<{ title: string; text?: string }> }
  | { type: "compare"; items: Array<{ title: string; points: string[]; best?: boolean }> }
  | { type: "table"; columns: string[]; rows: Cell[][] }
  | Chart
  | { type: "timeline"; items: Span[] }
  | { type: "progress"; label: string; value: Num; max: Num; unit?: string }
  | { type: "choices"; items: string[]; say?: string }
  | { type: "actions"; items: Array<{ title: string; say: string }> }
  | { type: "tabs"; items: Array<{ title: string; blocks: Block[] }> }
  | ({ type: "slider" } & Control)
  | ({ type: "stepper" } & Control);

export type BlockType = Block["type"];
export const BLOCK_TYPES: readonly BlockType[] = [
  "lead",
  "text",
  "stat",
  "stats",
  "rows",
  "list",
  "checklist",
  "steps",
  "compare",
  "table",
  "chart",
  "timeline",
  "progress",
  "choices",
  "actions",
  "tabs",
  "slider",
  "stepper",
];

/** A number or text as it stands, or a formula, which is checked to read. */
function valueAt(value: unknown, at: string): Value {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (isFormula(value)) return formulaAt(value, at);
  return needed(value, at, MOST.value);
}

function statOf(item: unknown, at: string): Stat {
  const o = objectAt(item, at, "{ label, value, unit?, note?, trend? }");
  const unit = words(o.unit, `${at}.unit`, MOST.unit);
  const note = words(o.note, `${at}.note`, MOST.note);
  const trend = optional(o.trend, `${at}.trend`, TRENDS);
  return {
    label: needed(o.label, `${at}.label`, MOST.label),
    value: valueAt(o.value, `${at}.value`),
    ...(unit ? { unit } : {}),
    ...(note ? { note } : {}),
    ...(trend ? { trend } : {}),
  };
}

function pairOf(item: unknown, at: string): Pair {
  const o = objectAt(item, at, "{ label, value }");
  return {
    label: needed(o.label, `${at}.label`, MOST.label),
    value: valueAt(o.value, `${at}.value`),
  };
}

const line = (item: unknown, at: string) => needed(item, at, MOST.note);

export function tableOf(o: Obj, at: string): Extract<Block, { type: "table" }> {
  const columns = listOf(o.columns, `${at}.columns`, 1, MOST.columns, (c, a) =>
    words(c, a, MOST.cell),
  );
  const rows = listOf(o.rows, `${at}.rows`, 0, MOST.rows, (row, a) => {
    if (!Array.isArray(row) || row.length > columns.length)
      throw new Error(`${a} must be a list of at most ${columns.length} cells.`);
    return row.map((cell, c): Cell => {
      if (cell === null || (typeof cell === "number" && Number.isFinite(cell))) return cell;
      if (isFormula(cell)) return formulaAt(cell, `${a}[${c}]`);
      return words(cell, `${a}[${c}]`, MOST.cell);
    });
  });
  return { type: "table", columns, rows };
}

/** A chart of entries, or of lines drawn over a range (`each`) from formulas. */
export function chartOf(o: Obj, at: string): Chart {
  const kind = optional(o.kind, `${at}.kind`, KINDS) ?? "bar";
  const unit = words(o.unit, `${at}.unit`, MOST.unit);
  const source = words(o.source, `${at}.source`, MOST.note);
  // A range's x is a number: 3 as well as "3".
  const x = typeof o.highlight === "number" ? String(o.highlight) : o.highlight;
  const highlight = words(x, `${at}.highlight`, MOST.cell);
  const foot = {
    ...(unit ? { unit } : {}),
    ...(source ? { source } : {}),
    ...(highlight ? { highlight } : {}),
  };
  if (o.each !== undefined) {
    // No entries, or none (as a chart reads once it is read), beside a range.
    if (Array.isArray(o.entries) ? o.entries.length > 0 : o.entries !== undefined)
      throw new Error(`${at} takes entries, or each with lines.`);
    const each = eachOf(o.each, `${at}.each`);
    const lines = listOf(o.lines, `${at}.lines`, 1, MOST.lines, (line, a) => lineOf(line, a, each));
    return { type: "chart", kind, entries: [], each, lines, ...foot };
  }
  const entries = listOf(o.entries, `${at}.entries`, 1, MOST.entries, (entry, a) => {
    const e = objectAt(entry, a, "{ title?, start?, group?, value }");
    const out: ChartEntry = { value: numOf(e.value, `${a}.value`) };
    for (const role of ["title", "start", "group"] as const) {
      const text = words(e[role], `${a}.${role}`, MOST.cell);
      if (text) out[role] = text;
    }
    return out;
  });
  return { type: "chart", kind, entries, ...foot };
}

function spanOf(item: unknown, at: string): Span {
  const o = objectAt(item, at, "{ title, start, end?, kind? }");
  const start = needed(o.start, `${at}.start`, 40);
  const end = words(o.end, `${at}.end`, 40);
  if (minutesOf(start) === null) throw new Error(`${at}.start is a time: HH:MM or RFC 3339.`);
  if (end && minutesOf(end) === null) throw new Error(`${at}.end is a time: HH:MM or RFC 3339.`);
  const kind = optional(o.kind, `${at}.kind`, SPANS);
  return {
    title: needed(o.title, `${at}.title`, MOST.label),
    start,
    ...(end ? { end } : {}),
    ...(kind ? { kind } : {}),
  };
}

/** Minutes after midnight of `HH:MM` or of an RFC 3339 time (local); null for neither. */
export function minutesOf(time: string): number | null {
  const clock = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (clock) {
    const [h, m] = [Number(clock[1]), Number(clock[2])];
    return h <= 24 && m < 60 ? h * 60 + m : null;
  }
  const at = Date.parse(time);
  if (Number.isNaN(at) || !/^\d{4}-\d{2}-\d{2}T/.test(time)) return null;
  const date = new Date(at);
  return date.getHours() * 60 + date.getMinutes();
}

function blockOf(item: unknown, at: string, nested: boolean): Block {
  const o = objectAt(item, at, `a part: { type, … } of ${BLOCK_TYPES.join(", ")}`);
  switch (o.type) {
    case "lead":
      return { type: "lead", text: needed(o.text, `${at}.text`, MOST.lead) };
    case "text":
      return { type: "text", text: needed(o.text, `${at}.text`, MOST.text) };
    case "stat":
      return { type: "stat", ...statOf(o, at) };
    case "stats":
      return { type: "stats", items: listOf(o.items, `${at}.items`, 2, 4, statOf) };
    case "rows":
      return { type: "rows", items: listOf(o.items, `${at}.items`, 1, MOST.items, pairOf) };
    case "list": {
      const items = listOf(o.items, `${at}.items`, 1, MOST.items, line);
      return { type: "list", items, ...(o.ordered === true ? { ordered: true } : {}) };
    }
    case "checklist":
      return {
        type: "checklist",
        items: listOf(o.items, `${at}.items`, 1, MOST.items, (i, a) => {
          const c = objectAt(i, a, "{ text, done? }");
          return {
            text: needed(c.text, `${a}.text`, MOST.note),
            ...(c.done ? { done: true } : {}),
          };
        }),
      };
    case "steps":
      return {
        type: "steps",
        items: listOf(o.items, `${at}.items`, 2, MOST.items, (i, a) => {
          const s = objectAt(i, a, "{ title, text? }");
          const text = words(s.text, `${a}.text`, 400);
          return { title: needed(s.title, `${a}.title`, MOST.label), ...(text ? { text } : {}) };
        }),
      };
    case "compare":
      return {
        type: "compare",
        items: listOf(o.items, `${at}.items`, 2, 3, (i, a) => {
          const c = objectAt(i, a, "{ title, points, best? }");
          const points = listOf(c.points, `${a}.points`, 1, 6, line);
          return {
            title: needed(c.title, `${a}.title`, MOST.label),
            points,
            ...(c.best ? { best: true } : {}),
          };
        }),
      };
    case "table":
      return tableOf(o, at);
    case "chart":
      return chartOf(o, at);
    case "timeline":
      return { type: "timeline", items: listOf(o.items, `${at}.items`, 1, MOST.items, spanOf) };
    case "progress": {
      const max = o.max === undefined ? 100 : numOf(o.max, `${at}.max`);
      if (typeof max === "number" && max <= 0) throw new Error(`${at}.max must be above 0.`);
      const unit = words(o.unit, `${at}.unit`, MOST.unit);
      return {
        type: "progress",
        label: needed(o.label, `${at}.label`, MOST.label),
        value: numOf(o.value, `${at}.value`),
        max,
        ...(unit ? { unit } : {}),
      };
    }
    case "choices": {
      const say = words(o.say, `${at}.say`, MOST.say);
      const items = listOf(o.items, `${at}.items`, 2, 8, (c, a) => needed(c, a, MOST.label));
      return { type: "choices", items, ...(say ? { say } : {}) };
    }
    case "actions":
      return {
        type: "actions",
        items: listOf(o.items, `${at}.items`, 1, 3, (i, a) => {
          const b = objectAt(i, a, "{ title, say }");
          return {
            title: needed(b.title, `${a}.title`, 40),
            say: needed(b.say, `${a}.say`, MOST.say),
          };
        }),
      };
    case "tabs":
      if (nested) throw new Error(`${at}: tabs do not hold tabs.`);
      return {
        type: "tabs",
        items: listOf(o.items, `${at}.items`, 2, MOST.tabs, (i, a) => {
          const t = objectAt(i, a, "{ title, blocks }");
          return {
            title: needed(t.title, `${a}.title`, 40),
            blocks: listOf(t.blocks, `${a}.blocks`, 1, MOST.inTab, (b, ab) => blockOf(b, ab, true)),
          };
        }),
      };
    case "slider":
    case "stepper":
      return { type: o.type, ...controlOf(o, at, o.type) };
    default:
      throw new Error(`${at}.type is one of ${BLOCK_TYPES.join(", ")}.`);
  }
}

/** The parts `value` describes, or an Error that says what to change. */
export function readBlocks(value: unknown, at = "blocks"): Block[] {
  const blocks = listOf(value, at, 1, MOST.blocks, (item, a) => blockOf(item, a, false));
  checkVars(blocks, at);
  return blocks;
}

/** One part read alone, as a card's is; its names are checked with its answer's (`checkVars`). */
export const readBlock = (item: unknown, at: string): Block => blockOf(item, at, false);
