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
  expect(lintApp("ports")).toEqual([]);
  expect(lintTarget({ name: "ports", dirs: ["apps/ports/ui"] })).toEqual([]);
  for (const folder of [CONTROLS, VALUES])
    expect(existsSync(join(folder, "ports.json")), folder).toBe(false);
});
