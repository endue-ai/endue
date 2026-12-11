import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lintTarget } from "../../../scripts/ds-lint.mjs";
import { lintApp } from "../../../scripts/ui-lint.mjs";

const ui = join(import.meta.dirname, "../ui");

describe("the theme and the design system", () => {
  it("reads every colour, font, size, radius and duration from the theme", () => {
    const page = readFileSync(join(ui, "index.html"), "utf8");
    for (const sheet of ["/_desk/tokens.css", "/_desk/base.css", "./style.css"])
      expect(page).toContain(`href="${sheet}"`);
    expect(lintApp("routines")).toEqual([]);
  });

  it("draws every control as a design system component", () => {
    expect(lintTarget({ name: "routines", dirs: ["apps/routines/ui"] })).toEqual([]);
  });
});
