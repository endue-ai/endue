// Usage draws on the design system: every value from a theme token, every control a component, and
// no baseline that excuses either.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { BASELINES as CONTROLS, lintTarget } from "../../../scripts/ds-lint.mjs";
import { lintApp, BASELINES as VALUES } from "../../../scripts/ui-lint.mjs";
import { app } from "./harness";

it("reads every value from theme tokens and draws every control with a component", () => {
  const html = readFileSync(join(app, "ui/index.html"), "utf8");
  expect(html).toContain('href="/_desk/tokens.css"');
  expect(html).toContain('href="/_desk/base.css"');
  expect(lintApp("usage")).toEqual([]);
  expect(lintTarget({ name: "usage", dirs: ["apps/usage/ui"] })).toEqual([]);
  for (const folder of [CONTROLS, VALUES])
    expect(existsSync(join(folder, "usage.json")), folder).toBe(false);
});
