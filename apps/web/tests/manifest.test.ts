import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { opener } from "../../../packages/runtime/src/policies/files";

const root = join(import.meta.dirname, "../../..");
const folder = join(root, "apps/web");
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

const EXTENSIONS = [
  "html",
  "htm",
  "xhtml",
  "xht",
  "shtml",
  "mhtml",
  "mht",
  "webarchive",
  "warc",
  "maff",
  "url",
  "webloc",
  "desktop",
  "lnk",
  "rss",
  "atom",
  "opml",
  "warc.gz",
];

describe("app.json", () => {
  it("is a UI app with one center surface and the 17 web patterns plus *.warc.gz", () => {
    const validate = manifestValidator();
    const web = manifest();
    expect(validate(web), JSON.stringify(validate.errors)).toBe(true);
    expect(web.entry).toBe("ui/index.html");
    expect(existsSync(join(folder, web.entry ?? "missing"))).toBe(true);
    expect(web).toMatchObject({ id: "endue.web", name: "Web", kind: "ui" });
    expect(web.surfaces).toEqual([
      { id: "main", title: "Web", titleMessage: "title", placement: "center" },
    ]);
    expect(web.contributes?.files).toEqual(
      EXTENSIONS.map((ext) => ({ pattern: `*.${ext}`, app: "endue.web" })),
    );
  });

  it("runs desk.files.open and desk.files.changed and may be asked for any file it holds none of", () => {
    // `/**` says only what may be asked: an install grants none of it, and each folder is still
    // asked for, or granted when the person opens a file there (ADR 0131, ADR 0260).
    expect(manifest().permissions).toEqual([
      { permission: "cmd:invoke", ids: ["desk.files.open", "desk.files.changed"] },
      { permission: "fs:read", paths: ["/**"] },
      { permission: "shell:open", schemes: ["http", "https", "mailto"] },
    ]);
  });

  it("the desk's opener rule picks web for every listed format", () => {
    // Layered as the runtime does (packages/runtime/src/policy.ts): each rule carries its owner.
    const owner = "endue.web";
    const rules = (manifest().contributes?.files ?? []).map((rule) => ({ ...rule, owner }));
    for (const ext of EXTENSIONS) expect(opener(rules, `~/Saved/page.${ext}`), ext).toBe(owner);
    expect(opener(rules, "~/Saved/crawl-00001.warc.gz")).toBe(owner);
    expect(opener(rules, "~/Saved/notes.md")).toBeUndefined();
    expect(opener(rules, "~/Saved/backup.tar.gz")).toBeUndefined();
  });

  it("autoloads: off at start, on when a file needs it, off after its last one (ADR 0046)", () => {
    expect(manifest().autoload).toBe(true);
  });
});
