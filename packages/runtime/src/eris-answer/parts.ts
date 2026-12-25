/**
 * The parts of her answer in one list (ADR 0891): for each, what it takes as a brain is told it
 * (`shape`) and one that reads (`example`). The tool's description is written from this list, and
 * the list's test holds each example to the reader, the drawing and the words for Eris, so what
 * she is told a part takes, what is read and what is drawn cannot drift apart. A part missing
 * here does not compile.
 */
import { BLOCK_TYPES, type BlockType } from "./blocks";

export interface PartSpec {
  /** Its fields after `type`, as the tool's description says them. */
  shape: string;
  /** One of it that reads; a formula in it names the list's `CONTROL`. */
  example: Record<string, unknown>;
}

/** The control the examples' formulas read. */
export const CONTROL = {
  type: "stepper",
  name: "guests",
  label: "Guests",
  value: 4,
  min: 1,
  max: 12,
  unit: "people",
};

export const PART_SPECS = {
  lead: { shape: "{text}", example: { text: "Two slots are free." } },
  text: { shape: "{text: Markdown}", example: { text: "Tuesday suits **most** of the team." } },
  stat: {
    shape: "{label, value, unit?, note?, trend?}",
    example: { label: "Eggs", value: "=guests * 2", unit: "eggs", note: "two each", trend: "up" },
  },
  stats: {
    shape: "{items: 2-4 stats}",
    example: {
      items: [
        { label: "Free", value: 4 },
        { label: "Busy", value: 2 },
      ],
    },
  },
  rows: {
    shape: "{items: [{label, value}]}",
    example: { items: [{ label: "Rate", value: "3.5%" }] },
  },
  list: { shape: "{items, ordered?}", example: { items: ["Milk", "Bread"], ordered: true } },
  checklist: {
    shape: "{items: [{text, done?}]}",
    example: { items: [{ text: "Bring ID", done: true }, { text: "Pay" }] },
  },
  steps: {
    shape: "{items: [{title, text?}]}",
    example: { items: [{ title: "Open the call" }, { title: "Share", text: "Pick a window." }] },
  },
  compare: {
    shape: "{items: 2-3 [{title, points, best?}]}",
    example: {
      items: [
        { title: "Tue", points: ["4 free"], best: true },
        { title: "Thu", points: ["2 free"] },
      ],
    },
  },
  table: { shape: "{columns, rows}", example: { columns: ["Day", "Rain"], rows: [["Mon", 3]] } },
  chart: {
    shape: "{kind, entries, unit?, source?, highlight?: the x it is about}",
    example: {
      kind: "line",
      entries: [
        { title: "Mon", value: 3 },
        { title: "Tue", value: 5 },
      ],
      unit: "mm",
      source: "KMA, 22 Dec 09:00",
      highlight: "Tue",
    },
  },
  timeline: {
    shape: "{items: [{title, start, end?, kind?: busy|free|mark}]}",
    example: { items: [{ title: "Lunch", start: "12:00", end: "13:00", kind: "free" }] },
  },
  progress: {
    shape: "{label, value, max?, unit?}",
    example: { label: "Saved", value: 3, max: 12, unit: "months" },
  },
  choices: {
    shape: "{items, say?: a line with {choice}}",
    example: { items: ["12 months", "18 months"], say: "Make it {choice}" },
  },
  actions: {
    shape: "{items: up to 3 [{title, say}]}",
    example: { items: [{ title: "Add to calendar", say: "Add it to my calendar" }] },
  },
  tabs: {
    shape: "{items: 2-5 [{title, blocks}]}",
    example: {
      items: [
        { title: "Today", blocks: [{ type: "text", text: "Two meetings." }] },
        { title: "Tomorrow", blocks: [{ type: "text", text: "Free." }] },
      ],
    },
  },
  slider: {
    shape: "{name, label, value, min, max, step?, unit?}",
    example: {
      name: "monthly",
      label: "Monthly",
      value: 500,
      min: 100,
      max: 2000,
      step: 100,
      unit: "USD",
    },
  },
  stepper: {
    shape: "{name, label, value, min?, max?, step?, unit?}",
    example: { name: "years", label: "Years", value: 3, min: 1, max: 10, step: 1, unit: "years" },
  },
} satisfies Record<BlockType, PartSpec>;

/** Every part with what it takes, in the parts' order, as the tool's description says them. */
export const PARTS_SAID = BLOCK_TYPES.map((type) => `${type} ${PART_SPECS[type].shape}`).join("; ");

/** A part of the list as a brain writes it. */
export const exampleOf = (type: BlockType): Record<string, unknown> => ({
  type,
  ...PART_SPECS[type].example,
});
