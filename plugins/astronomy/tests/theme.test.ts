import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { lintPlugin } from "../../../scripts/ui-lint.mjs";

it("uses the shared Desk theme in the observatory and observation viewer", () => {
  const page = readFileSync(new URL("../ui/index.html", import.meta.url), "utf8");
  expect(page).toContain('href="/_desk/tokens.css"');
  expect(page).toContain('href="/_desk/base.css"');
  expect(page).toContain('href="./portraits.css"');
  expect(lintPlugin("astronomy")).toEqual([]);
});
