import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";

const root = join(import.meta.dirname, "../../..");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

function manifestValidator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  // The manifest references the item, view and connector specs, which reference it back.
  for (const spec of ["app/v0", "item/v0", "view/v0", "connector/v0"]) {
    const dir = join(root, "specs", spec);
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".schema.json"))
      .sort())
      ajv.addSchema(readJson(join(dir, name)) as object);
  }
  const validate = ajv.getSchema("https://endue.ai/specs/app/v0/app.schema.json");
  if (!validate) throw new Error("cannot compile app.schema.json");
  return validate;
}

describe("app.json", () => {
  it("is a UI app with a centre surface, off until the person opens it", () => {
    const manifest = readJson(join(root, "apps/inspector/app.json")) as AppManifest;
    const validate = manifestValidator();
    expect(validate(manifest), JSON.stringify(validate.errors)).toBe(true);
    expect(manifest).toMatchObject({
      id: "desk.inspector",
      name: "Inspector",
      kind: "ui",
      entry: "ui/index.html",
      autoload: true,
      surfaces: [{ id: "main", title: "Inspector", titleMessage: "title", placement: "center" }],
    });
  });

  it("asks for what it reads and nothing more", () => {
    const manifest = readJson(join(root, "apps/inspector/app.json")) as AppManifest;
    expect(manifest.permissions).toEqual([
      { permission: "perm:manage" },
      { permission: "app:manage" },
      { permission: "cmd:invoke", ids: ["desk.inspect.open"] },
    ]);
  });
});
