import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { opener } from "../../../packages/runtime/src/policies/files";

const root = join(import.meta.dirname, "../../..");
const folder = join(root, "apps/docs");
const appSpec = join(root, "specs/app/v0");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

function manifestValidator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  // The manifest references the item, view and connector specs, which reference it back.
  for (const name of ["app/v0", "item/v0", "view/v0", "connector/v0"]) {
    const dir = join(appSpec, "../..", name);
    for (const file of readdirSync(dir)
      .filter((n) => n.endsWith(".schema.json"))
      .sort())
      ajv.addSchema(readJson(join(dir, file)) as object);
  }
  const validate = ajv.getSchema("https://endue.ai/specs/app/v0/app.schema.json");
  if (!validate) throw new Error("cannot compile app.schema.json");
  return validate;
}

const manifest = () => readJson(join(folder, "app.json")) as AppManifest;

const EXTENSIONS = [
  "docx",
  "docm",
  "dotx",
  "dotm",
  "doc",
  "dot",
  "odt",
  "ott",
  "fodt",
  "sxw",
  "rtf",
  "pages",
  "hwp",
  "hwpx",
  "abw",
  "wpd",
  "wps",
  "gdoc",
];

describe("app.json", () => {
  it("is a UI app with one center surface and the 18 file patterns", () => {
    const validate = manifestValidator();
    const docs = manifest();
    expect(validate(docs), JSON.stringify(validate.errors)).toBe(true);
    expect(docs).toMatchObject({
      id: "endue.docs",
      name: "Docs",
      kind: "ui",
      entry: "ui/index.html",
      messages: "messages",
    });
    expect(existsSync(join(folder, docs.entry ?? "missing"))).toBe(true);
    expect(docs.surfaces).toEqual([
      {
        id: "main",
        title: "Docs",
        titleMessage: "title",
        placement: "center",
        window: { size: { width: 960, height: 760 } },
      },
    ]);
    expect(docs.contributes?.files).toEqual(
      EXTENSIONS.map((ext) => ({ pattern: `*.${ext}`, app: "endue.docs" })),
    );
  });

  it("may be asked for any file and holds none: every read is asked for", () => {
    const permissions = manifest().permissions ?? [];
    // `/**` says only what may be asked: an install grants none of it, and each folder is still
    // asked for, or granted when the person opens a file there (ADR 0131, ADR 0260).
    expect(permissions).toEqual([
      {
        permission: "cmd:invoke",
        ids: ["desk.files.open", "desk.files.changed", "desk.files.recent-here"],
      },
      { permission: "fs:read", paths: ["/**"] },
      { permission: "shell:open", schemes: ["http", "https", "mailto"] },
    ]);
  });

  it("the desk's opener picks endue.docs for each format and nobody for .pdf", () => {
    const owner = "endue.docs";
    const rules = (manifest().contributes?.files ?? []).map((rule) => ({ ...rule, owner }));
    for (const ext of EXTENSIONS) {
      expect(opener(rules, `~/Documents/Report.${ext}`), ext).toBe("endue.docs");
    }
    expect(opener(rules, "~/Documents/report.pdf")).toBeUndefined();
  });

  it("autoloads: off at start, on when a file needs it, off after its last one (ADR 0046)", () => {
    expect(manifest().autoload).toBe(true);
  });
});
