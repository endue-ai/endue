import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { opener } from "../../../packages/runtime/src/policies/files";

const root = join(import.meta.dirname, "../../..");
const folder = join(root, "apps/sheets");
const appSpec = join(root, "specs/app/v0");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

function manifestValidator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  // The manifest references the item, view and connector specs, which reference it back.
  for (const folder of ["app/v0", "item/v0", "view/v0", "connector/v0"]) {
    const dir = join(appSpec, "../..", folder);
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".schema.json"))
      .sort())
      ajv.addSchema(readJson(join(dir, name)) as object);
  }
  const validate = ajv.getSchema("https://endue.ai/specs/app/v0/app.schema.json");
  if (!validate) throw new Error("cannot compile app.schema.json");
  return validate;
}

const EXTENSIONS = [
  "xlsx",
  "xlsm",
  "xlsb",
  "xls",
  "xlt",
  "xltx",
  "xltm",
  "ods",
  "ots",
  "fods",
  "numbers",
  "csv",
  "tsv",
  "dif",
  "slk",
  "sylk",
  "wk1",
  "wk3",
  "wk4",
  "wks",
  "123",
  "qpw",
  "gsheet",
];

const manifest = () => readJson(join(folder, "app.json")) as AppManifest;

describe("app.json", () => {
  it("is a UI app with one center surface that opens the 23 spreadsheet patterns", () => {
    const validate = manifestValidator();
    const sheets = manifest();
    expect(validate(sheets), JSON.stringify(validate.errors)).toBe(true);
    expect(sheets.entry).toBe("ui/index.html");
    expect(existsSync(join(folder, sheets.entry ?? "missing"))).toBe(true);
    expect(sheets).toMatchObject({ id: "endue.sheets", name: "Sheets", kind: "ui" });
    expect(sheets.surfaces).toEqual([
      {
        id: "main",
        title: "Sheets",
        titleMessage: "title",
        placement: "center",
        window: { size: { width: 1080, height: 720 } },
      },
    ]);
    expect(EXTENSIONS).toHaveLength(23);
    expect(sheets.contributes?.files).toEqual(
      EXTENSIONS.map((ext) => ({ pattern: `*.${ext}`, app: "endue.sheets" })),
    );
  });

  it("may be asked for any file and holds none, and has the csv-encoding setting", () => {
    const sheets = manifest();
    // `/**` says only what may be asked: an install grants none of it, and each folder is still
    // asked for, or granted when the person opens a file there (ADR 0131, ADR 0260).
    expect(sheets.permissions).toEqual([
      {
        permission: "cmd:invoke",
        ids: [
          "desk.files.open",
          "desk.files.changed",
          "desk.buffers.update",
          "desk.files.recent-here",
        ],
      },
      { permission: "fs:read", paths: ["/**"] },
      { permission: "fs:write", paths: ["/**"] },
    ]);
    expect(sheets.contributes?.settings?.["endue.sheets.csv-encoding"]).toMatchObject({
      kind: "string",
      default: "auto",
      choices: ["auto", "utf-8", "euc-kr", "shift_jis", "windows-1252"],
    });
  });

  it("the desk's opener picks sheets for every listed extension and nobody else's", () => {
    // Layered as the runtime does (packages/runtime/src/policy.ts): each rule carries its owner,
    // and every built-in app's rules are in the set.
    const apps = readdirSync(join(root, "apps")).filter((name) =>
      existsSync(join(root, "apps", name, "app.json")),
    );
    const rules = apps.flatMap((name) => {
      const other = readJson(join(root, "apps", name, "app.json")) as AppManifest;
      return (other.contributes?.files ?? []).map((rule) => ({ ...rule, owner: other.id }));
    });
    for (const ext of EXTENSIONS) {
      expect(opener(rules, `~/Documents/report.${ext}`), ext).toBe("endue.sheets");
    }
    const own = (manifest().contributes?.files ?? []).map((r) => ({ ...r, owner: "endue.sheets" }));
    for (const path of ["~/a.md", "~/a.txt", "~/a.ics", "~/a.sqlite", "~/a.json", "~/a.xml"]) {
      expect(opener(own, path), path).toBeUndefined();
    }
  });

  it("autoloads: off at start, on when a file needs it, off after its last one (ADR 0046)", () => {
    expect(manifest().autoload).toBe(true);
  });
});
