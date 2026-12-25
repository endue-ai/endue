// endue.replay's manifest: a built-in UI app that reads the replays of Eris's errands under
// computer:see, tells the person when a video is saved, and opens its own window.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";

const root = join(import.meta.dirname, "../../..");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const manifest = readJson(join(root, "apps/replay/app.json")) as AppManifest;

it("validates as a ui app under computer:see, ui:notify and desk.apps.open", () => {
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
  expect(manifest).toMatchObject({ id: "endue.replay", kind: "ui", autoload: true });
  expect(manifest.permissions).toEqual([
    { permission: "computer:see" },
    { permission: "ui:notify" },
    { permission: "cmd:invoke", ids: ["desk.apps.open"] },
  ]);
  const ids = (manifest.contributes?.commands ?? []).map((command) => command.id);
  expect(ids).toEqual(["endue.replay.open"]);
});

it("gives Eris its open command, which only opens a replay, in both languages' words", () => {
  const [command] = manifest.contributes?.commands ?? [];
  expect(command).toMatchObject({ id: "endue.replay.open", agent: true });
  expect(command?.description).toBeTruthy();
  expect(command?.irreversible).toBeUndefined();
  expect(command?.keywords).toEqual(expect.arrayContaining(["replay", "다시보기", "녹화"]));
});
