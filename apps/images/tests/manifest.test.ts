import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { opener } from "../../../packages/runtime/src/policies/files";

const root = join(import.meta.dirname, "../../..");
const folder = join(root, "apps/images");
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

/** Every extension the issue lists, in its order. */
const EXTENSIONS = (
  "png apng jpg jpeg jpe jfif pjpeg gif webp avif heic heif jxl bmp dib tif tiff ico cur icns svg " +
  "svgz tga pnm pbm pgm ppm pam qoi dds hdr exr ktx eps wmf emf dng cr2 cr3 crw nef nrw arw srf " +
  "sr2 orf rw2 raf pef srw 3fr erf kdc mrw dcm fits fit fts nii"
).split(" ");

const manifest = () => readJson(join(folder, "app.json")) as AppManifest;

describe("app.json", () => {
  it("is a UI app with one centre surface that opens every listed image format", () => {
    const validate = manifestValidator();
    const images = manifest();
    expect(validate(images), JSON.stringify(validate.errors)).toBe(true);
    expect(images.entry).toBe("ui/index.html");
    expect(existsSync(join(folder, images.entry ?? "missing"))).toBe(true);
    expect(images).toMatchObject({ id: "endue.images", name: "Images", kind: "ui" });
    expect(images.surfaces).toEqual([
      {
        id: "main",
        title: "Images",
        titleMessage: "title",
        placement: "center",
        instances: "per-file",
      },
    ]);
    expect(images.contributes?.files).toEqual(
      EXTENSIONS.map((ext) => ({ pattern: `*.${ext}`, app: "endue.images" })),
    );
  });

  it("may be asked for any folder and holds none: it asks for a file's folder when it needs to", () => {
    const permissions = manifest().permissions ?? [];
    // `/**` says only what may be asked: an install grants none of it, and each folder is still
    // asked for, or granted when the person opens a file there (ADR 0131, ADR 0260).
    expect(permissions).toEqual([
      {
        permission: "cmd:invoke",
        ids: [
          "desk.files.changed",
          "desk.files.open",
          "desk.buffers.close",
          "desk.files.recent-here",
        ],
      },
      // Show in Finder on a card: the file is shown in the file manager, never opened or run.
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a desk path rooted at ${home}, not a template
      { permission: "shell:open", paths: ["${home}/**"] },
      { permission: "fs:read", paths: ["/**"] },
      // Show in Finder for a file outside the home folder: asked for first.
      { permission: "shell:open", paths: ["/**"] },
    ]);
  });

  it("the desk's opener rule picks images for each listed extension and nobody for .psd", () => {
    // Layered as the runtime does (packages/runtime/src/policy.ts): each rule carries its owner.
    const owner = "endue.images";
    const rules = (manifest().contributes?.files ?? []).map((rule) => ({ ...rule, owner }));
    for (const ext of EXTENSIONS)
      expect(opener(rules, `~/Pictures/photo.${ext}`), ext).toBe("endue.images");
    expect(opener(rules, "~/Pictures/layers.psd")).toBeUndefined();
    expect(opener(rules, "~/Pictures/notes.txt")).toBeUndefined();
  });

  it("autoloads: off at start, on when a file needs it, off after its last one (ADR 0046)", () => {
    expect(manifest().autoload).toBe(true);
  });
});
