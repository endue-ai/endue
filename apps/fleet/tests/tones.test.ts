// Fleet's tones are the repository's own (ADR 0543): tones.mjs writes each file byte for byte as it
// is committed, from sine notes; each lasts under a second and weighs under 64 KiB, and the README
// says how they were made and under which licence.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { tones } from "../tones.mjs";
import { app, manifest } from "./fixtures";

it("the tones are the repository's own", () => {
  const made = tones() as Record<string, Buffer>;
  expect(Object.keys(made).sort()).toEqual(["failed", "finished", "needs-you"]);
  const choices = manifest().contributes?.settings?.["desk.fleet.sound"]?.choices;
  expect(choices).toEqual(["none", ...Object.keys(made)]);
  for (const [name, bytes] of Object.entries(made)) {
    const file = readFileSync(join(app, "ui/tones", `${name}.wav`));
    expect(file.equals(bytes), name).toBe(true);
    expect(file.length).toBeLessThan(64 * 1024);
    // 16-bit mono at the rate the header names.
    const rate = file.readUInt32LE(24);
    const seconds = file.readUInt32LE(40) / (rate * 2);
    expect(seconds).toBeGreaterThan(0.2);
    expect(seconds).toBeLessThan(1);
  }
  const readme = readFileSync(join(app, "README.md"), "utf8");
  expect(readme).toMatch(/tones\.mjs/u);
  expect(readme).toMatch(/sine/u);
  expect(readme).toMatch(/Apache-2\.0/u);
});
