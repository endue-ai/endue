/**
 * The quick tier of her answers (ADR 0875): a template names one common shape and takes a small
 * `data`, so a brain writes few words to show it, and the desk lays out the parts. Every template
 * takes a `headline` (the answer in one sentence, drawn first) and `actions` (up to three next
 * lines the person can send with a press). `calc` is the one whose numbers the person changes: its
 * inputs are sliders and steppers, its results formulas over their names (ADR 0889). Pure.
 */
import { type Block, chartOf, isObject, listOf, MOST, readBlocks, tableOf, words } from "./blocks";

export const TEMPLATES = [
  "summary",
  "number",
  "numbers",
  "compare",
  "steps",
  "checklist",
  "timeline",
  "table",
  "chart",
  "choices",
  "calc",
] as const;
export type Template = (typeof TEMPLATES)[number];

/** What each template's data holds, for the tool's description and for a refusal. */
export const DATA: Record<Template, string> = {
  summary: "{ headline, points?: [text], text? }",
  number: "{ label, value, unit?, note?, trend?: up|down|flat, rows?: [{ label, value }] }",
  numbers: "{ items: [{ label, value, unit?, note? }] (2-4), text? }",
  compare: "{ items: [{ title, points: [text], best? }] (2-3), text? }",
  steps: "{ items: [{ title, text? }] (2-12) }",
  checklist: "{ items: [{ text, done? }] }",
  timeline: "{ items: [{ title, start, end?, kind?: busy|free|mark }] } (times HH:MM)",
  table: "{ columns, rows }",
  chart:
    "{ kind?: bar|line|sparkline, entries: [{ title|start, group?, value }], unit?, source?, highlight? }",
  choices: "{ items: [text] (2-8), say?: a line with {choice} }",
  calc: "{ inputs: [{ name, label, value, min, max, step?, unit?, type?: slider|stepper }] (1-4), results: [{ label, value: formula, unit?, note? }] (1-4), chart?, text? }",
};

type Obj = Record<string, unknown>;

/** The parts each template's data makes, before the headline and the actions. */
const BODY: Record<Template, (d: Obj) => unknown[]> = {
  summary: (d) => [
    ...(d.points === undefined ? [] : [{ type: "list", items: d.points }]),
    ...(d.text === undefined ? [] : [{ type: "text", text: d.text }]),
  ],
  number: (d) => [
    { type: "stat", label: d.label, value: d.value, unit: d.unit, note: d.note, trend: d.trend },
    ...(d.rows === undefined ? [] : [{ type: "rows", items: d.rows }]),
  ],
  numbers: (d) => [
    { type: "stats", items: d.items },
    ...(d.text === undefined ? [] : [{ type: "text", text: d.text }]),
  ],
  compare: (d) => [
    { type: "compare", items: d.items },
    ...(d.text === undefined ? [] : [{ type: "text", text: d.text }]),
  ],
  steps: (d) => [{ type: "steps", items: d.items }],
  checklist: (d) => [{ type: "checklist", items: d.items }],
  timeline: (d) => [{ type: "timeline", items: d.items }],
  table: (d) => [tableOf(d, "data")],
  chart: (d) => [chartOf(d, "data")],
  choices: (d) => [{ type: "choices", items: d.items, say: d.say }],
  // What the person changes, then what follows from it: one number large, or a row of them.
  calc: (d) => {
    const inputs = listOf(d.inputs, "data.inputs", 1, 4, (input) =>
      isObject(input) ? { ...input, type: input.type ?? "slider" } : input,
    );
    const results = listOf(d.results, "data.results", 1, 4, (result) => result);
    const [only] = results;
    return [
      ...inputs,
      results.length === 1 && isObject(only)
        ? { ...only, type: "stat" }
        : { type: "stats", items: results },
      ...(d.chart === undefined
        ? []
        : [isObject(d.chart) ? { ...d.chart, type: "chart" } : d.chart]),
      ...(d.text === undefined ? [] : [{ type: "text", text: d.text }]),
    ];
  },
};

/** The parts of `template` over `data`, or an Error that says what to change. */
export function fromTemplate(template: unknown, data: unknown): Block[] {
  if (!TEMPLATES.includes(template as Template))
    throw new Error(`template is one of ${TEMPLATES.join(", ")}.`);
  const name = template as Template;
  if (!isObject(data)) throw new Error(`The ${name} template's data is ${DATA[name]}.`);
  const headline = words(data.headline, "data.headline", MOST.lead);
  const actions =
    data.actions === undefined
      ? []
      : [{ type: "actions", items: listOf(data.actions, "data.actions", 1, 3, (a) => a) }];
  if (name === "summary" && !headline) throw new Error("The summary template needs a headline.");
  const parts = [
    ...(headline ? [{ type: "lead", text: headline }] : []),
    ...BODY[name](data),
    ...actions,
  ].map(defined);
  try {
    return readBlocks(parts, "data");
  } catch (error) {
    throw new Error(`${(error as Error).message} (the ${name} template's data is ${DATA[name]})`);
  }
}

/** A part without the keys a template left undefined, so the part's own check sees only data. */
function defined(part: unknown): unknown {
  if (!isObject(part)) return part;
  return Object.fromEntries(Object.entries(part).filter(([, v]) => v !== undefined));
}
