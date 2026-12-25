import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const ui = join(import.meta.dirname, "../ui");

it("asks in the page's own dialog: no window.confirm, alert or prompt", () => {
  // An app's page is sandboxed with scripts only: those are ignored and confirm answers no.
  for (const name of readdirSync(ui).filter((n) => /\.(js|html)$/.test(n)))
    expect(readFileSync(join(ui, name), "utf8"), name).not.toMatch(/\b(confirm|alert|prompt)\s*\(/);
});
