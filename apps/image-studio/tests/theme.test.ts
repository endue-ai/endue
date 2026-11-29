import { expect, it } from "vitest";
import { lintApp } from "../../../scripts/ui-lint.mjs";

it("uses design tokens throughout the studio", () => {
  expect(lintApp("image-studio")).toEqual([]);
});
