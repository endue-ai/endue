// The values of a skill that change each time (ADR 0833): which a demonstration's values she
// guesses are blanks, how a date and a week fill themselves from today in the shape shown, and
// that a blank nobody filled stops the run before it starts.
import { describe, expect, it } from "vitest";
import type { ActStep, Step } from "./protocols";
import { asked, blankKindOf, filled, filledToday, guessBlanks, isoWeek } from "./skill-blanks";

const set = (title: string, value: string, more: Partial<ActStep> = {}): ActStep => ({
  kind: "act",
  act: "set",
  app: "com.apple.Numbers",
  name: "Numbers",
  role: "AXTextField",
  title,
  value,
  ...more,
});
const open: Step = { kind: "act", act: "open", app: "com.apple.Numbers", name: "Numbers" };
/** A Monday, in the ISO week 52 of 2026. */
const MONDAY = new Date(2026, 11, 21);

describe("which values are blanks", () => {
  it("dates, weeks, amounts and numbers, by their shape and their field's name", () => {
    expect(blankKindOf("2026-12-19")).toBe("date");
    expect(blankKindOf("12/19/2026")).toBe("date");
    expect(blankKindOf("19.12.2026")).toBe("date");
    expect(blankKindOf("W51")).toBe("week");
    expect(blankKindOf("2026-W51")).toBe("week");
    expect(blankKindOf("51주")).toBe("week");
    expect(blankKindOf("51", "Week")).toBe("week");
    expect(blankKindOf("51", "Count")).toBe("number");
    expect(blankKindOf("₩12,000")).toBe("amount");
    expect(blankKindOf("1,200", "Total")).toBe("amount");
    expect(blankKindOf("1,200", "합계")).toBe("amount");
    expect(blankKindOf("Quarterly report")).toBeUndefined();
    expect(blankKindOf("  ")).toBeUndefined();
  });

  it("guesses a blank on each such value, named by its field, and leaves the rest as typed", () => {
    const guessed = guessBlanks([
      open,
      set("Week", "W51"),
      set("Note", "send to the team"),
      set("Total", "1,200"),
      set("Week", "W51"),
    ]);
    expect(guessed.blanks).toEqual([
      { name: "Week", kind: "week", example: "W51" },
      { name: "Total", kind: "amount", example: "1,200" },
      { name: "Week 2", kind: "week", example: "W51" },
    ]);
    expect(guessed.steps.map((s) => (s.kind === "act" ? (s.blank ?? null) : null))).toEqual([
      null,
      "Week",
      null,
      "Total",
      "Week 2",
    ]);
  });
});

describe("filling the blanks", () => {
  it("the ISO week of a day", () => {
    expect(isoWeek(MONDAY)).toEqual({ year: 2026, week: 52 });
    expect(isoWeek(new Date(2026, 11, 19))).toEqual({ year: 2026, week: 51 });
    expect(isoWeek(new Date(2027, 0, 1))).toEqual({ year: 2026, week: 53 });
  });

  it("a date and a week fill themselves from today, in the shape shown", () => {
    const today = (kind: "date" | "week", example: string) =>
      filledToday({ name: "x", kind, example }, MONDAY);
    expect(today("date", "2026-12-19")).toBe("2026-12-21");
    expect(today("date", "2026.1.5")).toBe("2026.12.21");
    expect(today("date", "12/19/2026")).toBe("12/21/2026");
    expect(today("date", "19.12.26")).toBe("21.12.26");
    expect(today("week", "W51")).toBe("W52");
    expect(today("week", "2026-W51")).toBe("2026-W52");
    expect(today("week", "51주")).toBe("52주");
    expect(filledToday({ name: "x", kind: "amount", example: "1,200" }, MONDAY)).toBeUndefined();
  });

  it("asks only for the blanks that do not fill themselves", () => {
    const blanks = [
      { name: "Week", kind: "week" as const, example: "W51" },
      { name: "Total", kind: "amount" as const, example: "1,200" },
    ];
    expect(asked(blanks, MONDAY).map((b) => b.name)).toEqual(["Total"]);
    const steps = [
      open,
      set("Week", "W51", { blank: "Week" }),
      set("Total", "1,200", { blank: "Total" }),
    ];
    expect(filled(steps, blanks, { Total: "1,350" }, MONDAY)).toEqual({
      steps: [open, set("Week", "W52"), set("Total", "1,350")],
    });
    expect(filled(steps, blanks, {}, MONDAY)).toEqual({ missing: "Total" });
  });
});
