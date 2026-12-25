// @vitest-environment jsdom
// What Eris does with the desk's own windows and desktops without a model (`ours.json`, ADR 0999):
// each of its commands is one the desk has, and takes what the core gives it. Those of the desk's
// browser are its app's, which crates/desk-intent/tests/ours.rs looks at.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mounted } from "../keywords/desk-fixtures";

interface Own {
  key: string;
  command: string;
  args: Record<string, unknown>;
  app?: string;
}

const FILE = join(import.meta.dirname, "../../../../crates/desk-intent/ours.json");
const OURS = JSON.parse(readFileSync(FILE, "utf8")) as Own[];

/** What the core puts in place of the names an act's arguments hold. */
const MEANT: Record<string, unknown> = { $window: "w1", $tab: "t1", $number: 2 };

const filled = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(filled);
  if (typeof value !== "string" || !value.startsWith("$")) return value;
  const name = value.replace("?", "");
  if (!(name in MEANT)) throw new Error(`${value} stands for nothing`);
  return MEANT[name];
};

/** The arguments of `own` with everything known, and without what it may go without. */
const given = (own: Own) => {
  const all = Object.entries(own.args);
  const sure = all.filter(([, value]) => !String(value).endsWith("?"));
  return [all, sure].map((args) =>
    Object.fromEntries(args.map(([name, value]) => [name, filled(value)])),
  );
};

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("what Eris does with the desk's own windows", () => {
  it("runs commands the desk has, with arguments they take", { timeout: 30_000 }, async () => {
    const { defined, desk } = await mounted();
    const ajv = new Ajv2020({ strict: false });
    const ours = OURS.filter((own) => !own.app);
    expect(ours.length).toBeGreaterThan(20);
    for (const own of ours) {
      const spec = defined.get(own.command);
      expect(spec, `${own.key}: ${own.command}`).toBeDefined();
      const takes = spec?.agent?.args ?? spec?.argsSchema;
      for (const args of given(own)) {
        // A command without a schema takes nothing.
        const fits = takes ? ajv.validate(takes, args) : !Object.keys(args).length;
        expect(fits, `${own.key} ${JSON.stringify(args)}: ${ajv.errorsText()}`).toBe(true);
      }
    }
    desk.dispose();
  });
});
