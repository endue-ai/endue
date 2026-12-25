// endue.mac-windows's manifest: a built-in UI app that sees and acts on the Mac's windows through the
// core's computer.* and notifies, opens its picture windows and asks the desk where they are drawn,
// keeps the windows' places and its pictures in its settings, and offers agents only its open command.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";

const root = join(import.meta.dirname, "../../..");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const manifest = readJson(join(root, "apps/mac-windows/app.json")) as AppManifest;

it("validates as a ui app under computer:see, computer:control, ui:notify and three desk commands", () => {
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
  expect(manifest).toMatchObject({ id: "endue.mac-windows", kind: "ui", autoload: true });
  expect(manifest.permissions).toEqual([
    { permission: "computer:see" },
    { permission: "computer:control" },
    { permission: "ui:notify" },
    {
      permission: "cmd:invoke",
      ids: ["desk.apps.open", "desk.windows.body", "desk.windows.resize"],
    },
  ]);
  const settings = manifest.contributes?.settings ?? {};
  expect(settings["endue.mac-windows.places"]).toMatchObject({ kind: "array", default: [] });
  expect(settings["endue.mac-windows.pictures"]).toMatchObject({ kind: "object", default: {} });
  expect(settings["endue.mac-windows.opening"]).toMatchObject({ kind: "array", default: [] });
  const ids = (manifest.contributes?.commands ?? []).map((command) => command.id);
  expect(ids).toEqual([
    "endue.mac-windows.open",
    "endue.mac-windows.keep",
    "endue.mac-windows.put-back",
  ]);
  // Eris may open the page; keeping and putting back the places stay the person's.
  const agents = (manifest.contributes?.commands ?? []).filter((command) => command.agent);
  expect(agents.map((command) => command.id)).toEqual(["endue.mac-windows.open"]);
  expect(agents[0]).toMatchObject({
    runs: { command: "desk.apps.open", args: { app: "endue.mac-windows" } },
  });
  expect(agents[0]?.description).toBeTruthy();
  expect(agents[0]?.keywords).toEqual(expect.arrayContaining(["mac", "맥 창"]));
});
