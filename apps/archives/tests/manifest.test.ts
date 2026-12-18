import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { opener } from "../../../packages/runtime/src/policies/files";

const root = join(import.meta.dirname, "../../..");
const folder = join(root, "apps/archives");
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

/** Every pattern the issue lists, in its order. */
const PATTERNS = (
  "*.zip *.zipx *.jar *.war *.ear *.apk *.aab *.ipa *.xpi *.crx *.nupkg *.whl *.egg *.appx " +
  "*.appxbundle *.msix *.msixbundle *.tar *.tgz *.tbz *.tbz2 *.txz *.tzst *.gz *.bz2 *.xz *.lzma " +
  "*.zst *.lz4 *.Z *.7z *.rar *.cab *.iso *.deb *.rpm *.gem *.pkg *.xar *.msi *.dmg *.img *.vhd " +
  "*.vhdx *.vmdk *.qcow2 *.wim *.snap *.AppImage *.arj *.lha *.lzh *.torrent"
).split(" ");

const manifest = () => readJson(join(folder, "app.json")) as AppManifest;

describe("app.json", () => {
  it("is a UI app with one center surface that opens every listed format", () => {
    const validate = manifestValidator();
    const archives = manifest();
    expect(validate(archives), JSON.stringify(validate.errors)).toBe(true);
    expect(archives).toMatchObject({ id: "endue.archives", name: "Archives", kind: "ui" });
    expect(archives.entry).toBe("ui/index.html");
    expect(existsSync(join(folder, archives.entry ?? "missing"))).toBe(true);
    expect(archives.surfaces).toEqual([
      { id: "main", title: "Archives", titleMessage: "title", placement: "center" },
    ]);
    expect(archives.contributes?.files).toEqual(
      PATTERNS.map((pattern) => ({ pattern, app: "endue.archives" })),
    );
  });

  it("may be asked for any file and holds none: every read and write is asked for", () => {
    const permissions = manifest().permissions ?? [];
    // `/**` says only what may be asked: an install grants none of it, and each folder is still
    // asked for, or granted when the person opens a file there (ADR 0131, ADR 0260).
    expect(permissions).toEqual([
      {
        permission: "cmd:invoke",
        ids: [
          "desk.files.open",
          "desk.files.changed",
          "desk.palette.pick",
          "desk.files.recent-here",
        ],
      },
      { permission: "fs:read", paths: ["/**"] },
      { permission: "fs:write", paths: ["/**"] },
    ]);
  });

  it("the desk's opener picks endue.archives for each pattern and compound names", () => {
    const owner = "endue.archives";
    const rules = (manifest().contributes?.files ?? []).map((rule) => ({ ...rule, owner }));
    for (const pattern of PATTERNS) {
      const name = `~/Downloads/x${pattern.slice(1)}`;
      expect(opener(rules, name), name).toBe(owner);
    }
    for (const name of ["x.tar.gz", "x.tar.zst", "x.Z", "x.AppImage", "SETUP.EXE.ZIP", "a.TGZ"])
      expect(opener(rules, `~/Downloads/${name}`), name).toBe(owner);
    expect(opener(rules, "~/Downloads/x.txt")).toBeUndefined();
  });

  it("autoloads: off at start, on when a file needs it, off after its last one (ADR 0046)", () => {
    expect(manifest().autoload).toBe(true);
  });
});
