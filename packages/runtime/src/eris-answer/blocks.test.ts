// Her answer's parts (ADR 0875): what a brain composes is checked part by part, with a reason it
// can act on; the quick tier's templates make the same parts from a small data.
import { describe, expect, it } from "vitest";
import { readBlocks } from "./blocks";
import { fromTemplate, TEMPLATES } from "./templates";

describe("her answer's parts", () => {
  it("reads every kind of part, leaving out what was not given", () => {
    const blocks = [
      ...readBlocks([
        { type: "lead", text: " Two slots are free. " },
        { type: "stat", label: "Monthly", value: 500000, unit: "KRW", trend: "up" },
        {
          type: "stats",
          items: [
            { label: "A", value: 1 },
            { label: "B", value: "2" },
          ],
        },
        { type: "rows", items: [{ label: "Rate", value: "3.5%" }] },
        { type: "list", items: ["one"], ordered: true },
        { type: "checklist", items: [{ text: "Bring ID", done: true }, { text: "Pay" }] },
        { type: "steps", items: [{ title: "Open" }, { title: "Share", text: "Pick a window" }] },
        {
          type: "compare",
          items: [
            { title: "Tue", points: ["4 free"], best: true },
            { title: "Thu", points: ["2 free"] },
          ],
        },
        { type: "table", columns: ["Day", "Rain"], rows: [["Mon", 3]] },
        { type: "chart", entries: [{ title: "Mon", value: 3 }] },
      ]),
      ...readBlocks([
        {
          type: "timeline",
          items: [{ title: "Lunch", start: "12:00", end: "13:00", kind: "free" }],
        },
        { type: "progress", label: "Saved", value: 3, max: 12, unit: "months" },
        { type: "choices", items: ["12 months", "18 months"], say: "Make it {choice}" },
        { type: "actions", items: [{ title: "Add to calendar", say: "Add it to my calendar" }] },
        {
          type: "tabs",
          items: [
            { title: "A", blocks: [{ type: "text", text: "a" }] },
            { title: "B", blocks: [{ type: "text", text: "b" }] },
          ],
        },
      ]),
    ];
    expect(blocks.map((b) => b.type)).toEqual([
      "lead",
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
    ]);
    expect(blocks[0]).toEqual({ type: "lead", text: "Two slots are free." });
    expect(blocks[1]).toEqual({
      type: "stat",
      label: "Monthly",
      value: 500000,
      unit: "KRW",
      trend: "up",
    });
    expect(blocks[5]).toEqual({
      type: "checklist",
      items: [{ text: "Bring ID", done: true }, { text: "Pay" }],
    });
    expect(blocks[9]).toEqual({
      type: "chart",
      kind: "bar",
      entries: [{ title: "Mon", value: 3 }],
    });
    expect(blocks[11]).toMatchObject({ type: "progress", max: 12 });
  });

  it("refuses a part with a reason that names where and what to change", () => {
    expect(() => readBlocks([])).toThrow(/blocks holds 1 to 12 items/);
    expect(() => readBlocks([{ type: "pie" }])).toThrow(/blocks\[0\]\.type is one of lead, text/);
    expect(() => readBlocks([{ type: "stat", label: "x" }])).toThrow(
      /blocks\[0\]\.value is needed/,
    );
    expect(() => readBlocks([{ type: "steps", items: [{ title: "only" }] }])).toThrow(
      /blocks\[0\]\.items holds 2 to 12 items/,
    );
    expect(() =>
      readBlocks([{ type: "timeline", items: [{ title: "x", start: "noon" }] }]),
    ).toThrow(/start is a time: HH:MM or RFC 3339/);
    expect(() =>
      readBlocks([
        {
          type: "tabs",
          items: [
            { title: "a", blocks: [{ type: "tabs", items: [] }] },
            { title: "b", blocks: [{ type: "text", text: "b" }] },
          ],
        },
      ]),
    ).toThrow(/tabs do not hold tabs/);
    expect(() => readBlocks([{ type: "text", text: "x".repeat(2001) }])).toThrow(/2000/);
  });
});

describe("the quick tier's templates", () => {
  it("each template makes its parts after the headline, and actions last", () => {
    expect(
      fromTemplate("number", {
        headline: "You save 6,000,000 won.",
        label: "In 12 months",
        value: 6000000,
        unit: "KRW",
        rows: [{ label: "Monthly", value: 500000 }],
        actions: [{ title: "Make it 18", say: "Make it 18 months" }],
      }),
    ).toEqual([
      { type: "lead", text: "You save 6,000,000 won." },
      { type: "stat", label: "In 12 months", value: 6000000, unit: "KRW" },
      { type: "rows", items: [{ label: "Monthly", value: 500000 }] },
      { type: "actions", items: [{ title: "Make it 18", say: "Make it 18 months" }] },
    ]);
    expect(fromTemplate("table", { columns: ["Day"], rows: [["Mon"]] })).toEqual([
      { type: "table", columns: ["Day"], rows: [["Mon"]] },
    ]);
    expect(fromTemplate("summary", { headline: "Yes.", points: ["a", "b"] })).toEqual([
      { type: "lead", text: "Yes." },
      { type: "list", items: ["a", "b"] },
    ]);
  });

  it("every template is known by name, and a wrong data says what the template takes", () => {
    expect(TEMPLATES).toContain("timeline");
    expect(() => fromTemplate("poster", {})).toThrow(/template is one of summary, number/);
    expect(() => fromTemplate("compare", { items: [{ title: "A", points: ["x"] }] })).toThrow(
      /holds 2 to 3 items.*the compare template's data is/,
    );
    expect(() => fromTemplate("summary", { points: ["a"] })).toThrow(/needs a headline/);
    expect(() => fromTemplate("steps", "1. a")).toThrow(/The steps template's data is/);
  });
});
