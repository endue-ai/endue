import { describe, expect, it } from "vitest";
import { lintApp } from "../../../scripts/ui-lint.mjs";

describe("the theme", () => {
  it("reads every colour, font, size, radius and duration from the theme", () => {
    expect(lintApp("permissions")).toEqual([]);
  });
});
