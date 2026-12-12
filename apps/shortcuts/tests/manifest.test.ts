// endue.shortcuts's manifest (ADR 0640): a built-in UI app whose only reach is the core's
// desk.shortcuts.* commands, and whose setting `chosen` keeps the person's choice.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";

const root = join(import.meta.dirname, "../../..");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const manifest = readJson(join(root, "apps/shortcuts/app.json")) as AppManifest;

it("validates as a ui app that invokes only desk.shortcuts.* and keeps `chosen`", () => {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  for (const spec of ["app/v0", "item/v0", "view/v0", "connector/v0", "memory/v0"]) {
    const dir = join(root, "specs", spec);
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".schema.json"))
      .sort())
      ajv.addSchema(readJson(join(dir, name)) as object);
  }
  const validate = ajv.getSchema("https://endue.ai/specs/app/v0/app.schema.json");
  expect(validate?.(manifest), JSON.stringify(validate?.errors)).toBe(true);
  expect(manifest).toMatchObject({ id: "endue.shortcuts", kind: "ui", autoload: true });
  expect(manifest.permissions).toEqual([{ permission: "cmd:invoke", ids: ["desk.shortcuts.*"] }]);
  const settings = manifest.contributes?.settings ?? {};
  expect(settings["endue.shortcuts.chosen"]).toMatchObject({ kind: "array", default: [] });
  // The app offers agents nothing of its own: the core's commands are what they run.
  for (const command of manifest.contributes?.commands ?? []) expect(command.agent).toBeFalsy();
});
