import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { opener } from "../../../packages/runtime/src/policies/files";

const root = join(import.meta.dirname, "../../..");
const folder = join(root, "apps/data");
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

const manifest = () => readJson(join(folder, "app.json")) as AppManifest;

/** The 25 patterns of the requirement and `.env` itself, which `*.env` covers only by luck. */
const PATTERNS = [
  "*.json",
  "*.jsonc",
  "*.json5",
  "*.jsonl",
  "*.ndjson",
  "*.yaml",
  "*.yml",
  "*.toml",
  "*.xml",
  "*.xsd",
  "*.xsl",
  "*.xslt",
  "*.plist",
  "*.ini",
  "*.cfg",
  "*.conf",
  "*.properties",
  "*.env",
  ".env",
  ".env.*",
  "*.hcl",
  "*.tf",
  "*.tfvars",
  "*.msgpack",
  "*.bson",
  "*.cbor",
];

describe("app.json", () => {
  it("is a UI app with one centre surface and the 26 file patterns", () => {
    const validate = manifestValidator();
    const data = manifest();
    expect(validate(data), JSON.stringify(validate.errors)).toBe(true);
    expect(data.entry).toBe("ui/index.html");
    expect(existsSync(join(folder, data.entry ?? "missing"))).toBe(true);
    expect(data).toMatchObject({ id: "endue.data", name: "Data", kind: "ui" });
    expect(data.surfaces).toEqual([
      {
        id: "main",
        title: "Data",
        titleMessage: "title",
        placement: "center",
        instances: "per-file",
      },
    ]);
    expect(data.contributes?.files).toEqual(
      PATTERNS.map((pattern) => ({ pattern, app: "endue.data" })),
    );
    expect(data.contributes?.files).toHaveLength(26);
  });

  it("may be asked for any file and holds none: every file is asked for when it opens", () => {
    const data = manifest();
    // `/**` says only what may be asked: an install grants none of it, and each folder is still
    // asked for, or granted when the person opens a file there (ADR 0131, ADR 0260).
    expect(data.permissions).toEqual([
      {
        permission: "cmd:invoke",
        ids: [
          "desk.files.open",
          "desk.files.changed",
          "desk.palette.pick",
          "desk.buffers.update",
          "desk.files.recent-here",
        ],
      },
      { permission: "fs:read", paths: ["/**"] },
      { permission: "fs:write", paths: ["/**"] },
    ]);
  });

  it("has the mask-secrets setting, on by default", () => {
    expect(manifest().contributes?.settings?.["endue.data.mask-secrets"]).toMatchObject({
      kind: "boolean",
      default: true,
    });
  });

  it("the desk's opener rule picks data for every pattern, .env and .env.local included", () => {
    // Layered as the runtime does (packages/runtime/src/policy.ts): each rule carries its owner.
    const owner = "endue.data";
    const rules = (manifest().contributes?.files ?? []).map((rule) => ({ ...rule, owner }));
    const names = [
      "package.json",
      "settings.jsonc",
      "config.json5",
      "events.jsonl",
      "events.ndjson",
      "docker-compose.yaml",
      "ci.yml",
      "Cargo.toml",
      "pom.xml",
      "schema.xsd",
      "style.xsl",
      "style.xslt",
      "Info.plist",
      "php.ini",
      "setup.cfg",
      "nginx.conf",
      "app.properties",
      "prod.env",
      ".env",
      ".env.local",
      "config.hcl",
      "main.tf",
      "prod.tfvars",
      "dump.msgpack",
      "dump.bson",
      "dump.cbor",
    ];
    for (const name of names) expect(opener(rules, `~/data/${name}`), name).toBe("endue.data");
    expect(opener(rules, "~/data/notes.md")).toBeUndefined();
    expect(opener(rules, "~/data/environment")).toBeUndefined();
  });

  it("autoloads: off at start, on when a file needs it, off after its last one (ADR 0046)", () => {
    expect(manifest().autoload).toBe(true);
  });
});
