// A skill's steps between the core and the kept protocol (ADR 0833): which ways of hers are worth
// offering, the card's first draft with its guessed blanks, a value turned into a blank and back,
// and a gone step fixed from the turn that found its element again.
import type { ComputerStep } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { Protocol } from "./protocols";
import { actOf, computerOf, draftOf, fixOf, keepable, repaired, withBlank } from "./skill-steps";

const NUMBERS = { app: "com.apple.Numbers", name: "Numbers" };
const open: ComputerStep = { act: "open", ...NUMBERS };
const week: ComputerStep = {
  act: "set",
  ...NUMBERS,
  role: "AXTextField",
  title: "Week",
  value: "W51",
};
const exportIt: ComputerStep = { act: "press", ...NUMBERS, role: "AXButton", title: "Export" };

describe("a way of hers", () => {
  it("is offered when every act was written and it did enough besides opening apps", () => {
    expect(keepable({ steps: [open, week, exportIt], left: 0 })).toBe(true);
    expect(keepable({ steps: [open, week, exportIt], left: 1 })).toBe(false);
    expect(keepable({ steps: [open, exportIt], left: 0 })).toBe(false);
    expect(keepable({ steps: [open, open], left: 0 })).toBe(false);
  });

  it("goes between the core's shape and the kept one without its blank", () => {
    expect(actOf(week)).toEqual({ kind: "act", ...week });
    expect(computerOf({ ...actOf(week), blank: "Week" })).toEqual(week);
  });
});

describe("the card's draft", () => {
  it("starts with her guess of the blanks, and says what was left out", () => {
    const draft = draftOf([open, week, exportIt], 1, "watched");
    expect(draft.blanks).toEqual([{ name: "Week", kind: "week", example: "W51" }]);
    expect(draft.steps[1]).toEqual({ kind: "act", ...week, blank: "Week" });
    expect(draft.left).toBe(1);
    expect(draft.from).toBe("watched");
  });

  it("turns a value into a blank and back, keeping only the blanks a step uses", () => {
    const draft = draftOf([open, week, exportIt], 0, "hers");
    const fixed = withBlank(draft, 1, undefined);
    expect(fixed.steps[1]).toEqual({ kind: "act", ...week });
    expect(fixed.blanks).toEqual([]);
    const renamed = withBlank(draft, 1, "Report week");
    expect(renamed.steps[1]).toMatchObject({ blank: "Report week", value: "W51" });
    expect(renamed.blanks).toEqual([{ name: "Report week", kind: "week", example: "W51" }]);
    expect(withBlank(draft, 2, "x")).toBe(draft);
  });
});

describe("a gone step", () => {
  it("is fixed from the last step of its app and act that her turn took", () => {
    const renamed: ComputerStep = { ...exportIt, title: "Export…" };
    const other: ComputerStep = { ...renamed, app: "com.apple.Pages", name: "Pages" };
    const gone = actOf(exportIt);
    expect(fixOf([open, renamed, other], gone)).toEqual(renamed);
    expect(fixOf([open, week], gone)).toBeUndefined();
    const skill: Protocol = {
      phrase: "weekly report",
      steps: [actOf(open), { ...actOf(week), blank: "Week" }, gone],
      blanks: [{ name: "Week", kind: "week", example: "W51" }],
    };
    const fixed = repaired(skill, 2, renamed);
    expect(fixed.steps[2]).toEqual({ kind: "act", ...exportIt, title: "Export…" });
    expect(fixed.steps[1]).toEqual(skill.steps[1]);
    expect(fixed.blanks).toEqual(skill.blanks);
  });
});
