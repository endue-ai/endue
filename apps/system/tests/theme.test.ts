import { describe, expect, it } from "vitest";
import { lintTarget } from "../../../scripts/ds-lint.mjs";
import { lintApp } from "../../../scripts/ui-lint.mjs";

describe("the theme and the design system", () => {
  it("reads every colour, font, size, radius and duration from the theme", () => {
    expect(lintApp("system")).toEqual([]);
  });

  it("draws every control as a design system component", () => {
    expect(lintTarget({ name: "system", dirs: ["apps/system/ui"] })).toEqual([]);
  });
});
