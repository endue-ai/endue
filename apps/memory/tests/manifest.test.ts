import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { catalog } from "./english";

const root = join(import.meta.dirname, "../../..");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const manifest = readJson(join(root, "apps/memory/app.json")) as AppManifest;

function manifestValidator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  for (const spec of ["app/v0", "item/v0", "view/v0", "connector/v0", "memory/v0"]) {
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
    const validate = manifestValidator();
    expect(validate(manifest), JSON.stringify(validate.errors)).toBe(true);
    expect(manifest).toMatchObject({
      id: "endue.memory",
      kind: "ui",
      entry: "ui/index.html",
      autoload: true,
      surfaces: [{ id: "main", title: "Memory", placement: "center" }],
    });
  });

  it("asks for reading and keeping memory, and nothing more", () => {
    expect(manifest.permissions).toEqual([
      { permission: "memory:read" },
      { permission: "memory:write" },
    ]);
  });

  it("opens from the palette through desk.apps.open", () => {
    expect(manifest.contributes?.commands).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "endue.memory.open",
          agent: true,
          runs: { command: "desk.apps.open", args: { app: "endue.memory" } },
        }),
        expect.objectContaining({ id: "endue.memory.find", agent: true, readOnly: true }),
        expect.objectContaining({ id: "endue.memory.forget", agent: true, irreversible: true }),
      ]),
    );
  });

  it("has its catalogs in the desk's six languages, and its titles are its English messages", () => {
    expect(manifest.messages).toBe("messages");
    expect(readdirSync(join(root, "apps/memory/messages")).sort()).toEqual(
      ["de", "en", "fr", "ja", "ko", "zh"].map((l) => `${l}.json`),
    );
    const english = catalog("en");
    const titled = [manifest.surfaces?.[0], ...(manifest.contributes?.commands ?? [])];
    for (const entry of titled) {
      expect(entry?.titleMessage).toBeTruthy();
      expect(english[entry?.titleMessage as string]).toBe(entry?.title);
    }
  });
});
