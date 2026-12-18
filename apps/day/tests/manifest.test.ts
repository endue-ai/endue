// endue.day's manifest (ADR 0813): a built-in UI app that reads the day's kinds of the desk's index
// and invokes only the desk's morning switch, its full Today view and its connections.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";

const root = join(import.meta.dirname, "../../..");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const manifest = readJson(join(root, "apps/day/app.json")) as AppManifest;

it("validates as a ui app that reads events, tasks and messages and opens nothing else", () => {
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
  expect(manifest).toMatchObject({ id: "endue.day", kind: "ui" });
  expect(manifest.permissions).toEqual([
    { permission: "data:read", kinds: ["event", "task", "message"] },
    {
      permission: "cmd:invoke",
      ids: ["desk.day.morning", "desk.today.open", "desk.connectors.open"],
    },
  ]);
  const open = manifest.contributes?.commands?.find((c) => c.id === "endue.day.open");
  expect(open?.runs).toEqual({ command: "desk.apps.open", args: { app: "endue.day" } });
  for (const command of manifest.contributes?.commands ?? []) expect(command.agent).toBeFalsy();
});
