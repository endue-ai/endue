import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { BASELINES as CONTROLS, lintTarget } from "../../../scripts/ds-lint.mjs";
import { lintApp, BASELINES as VALUES } from "../../../scripts/ui-lint.mjs";
import { app } from "./harness";

it("uses theme tokens only", () => {
  const html = readFileSync(join(app, "ui/index.html"), "utf8");
  expect(html).toContain('href="/_desk/tokens.css"');
  expect(html).toContain('href="/_desk/base.css"');
  expect(lintApp("traffic")).toEqual([]);
  expect(lintTarget({ name: "traffic", dirs: ["apps/traffic/ui"] })).toEqual([]);
  for (const folder of [CONTROLS, VALUES])
    expect(existsSync(join(folder, "traffic.json")), folder).toBe(false);
});
