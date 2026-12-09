// Every catalog the desk ships beside its modules (`<module>/messages/<lang>.json`, ADR 0250), and
// the shell's, is a valid catalog, and every language says what English says.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { LANGUAGES } from "@endue-ai/bridge";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";

const repo = join(import.meta.dirname, "../../../..");
const schema = JSON.parse(
  readFileSync(join(repo, "specs/app/v0/messages.schema.json"), "utf8"),
) as object;
const validate = new Ajv2020({ strict: true, allErrors: true }).compile(schema);

function folders(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (!statSync(path).isDirectory() || name === "node_modules") continue;
    if (name === "messages") out.push(path);
    else folders(path, out);
  }
  return out;
}

const read = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;

/** A module's prefix: its folder in camelCase (settings-ui reads settingsUi). */
const prefixOf = (folder: string) =>
  basename(dirname(folder)).replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
/** The folders inside another module's, whose ids start with a name of their own. */
const INSIDE: Record<string, string> = {
  "surface/endue/inside": "spaceInside",
  "surface/space-community": "community",
  "surface/space-documents": "spaceDocs",
  "surface/space-projects": "projects",
};

// The app's page and its Rust shell (`desktop/desk/shell/messages`, ADR 0276) ship catalogs too.
const found = ["packages/runtime/src", "desktop/desk/src", "desktop/desk/shell"].flatMap((dir) =>
  folders(join(repo, dir)),
);

describe("the runtime's catalogs", () => {
  it("every catalog is valid and one of the desk's languages'", () => {
    expect(found.length).toBeGreaterThan(0);
    for (const folder of found)
      for (const file of readdirSync(folder)) {
        const where = `${relative(repo, folder)}/${file}`;
        expect(LANGUAGES as readonly string[], where).toContain(basename(file, ".json"));
        const valid = validate(read(join(folder, file)));
        expect(valid, `${where}: ${JSON.stringify(validate.errors)}`).toBe(true);
      }
  });

  // The ids' parameters and plural forms are scripts/catalog-lint.mjs's (just check).
  it("a module has every id English has in every language (DS-03, ADR 0458)", () => {
    for (const folder of found) {
      const ids = (lang: string) => Object.keys(read(join(folder, `${lang}.json`))).sort();
      for (const lang of LANGUAGES)
        expect(ids(lang), `${relative(repo, folder)}/${lang}.json`).toEqual(ids("en"));
    }
  });

  it("an id lives in one module and starts with that module's name", () => {
    const src = join(repo, "packages/runtime/src");
    const owners = new Map<string, string>();
    for (const folder of found.filter((f) => f.startsWith(src))) {
      const module = relative(src, dirname(folder)).split(sep).join("/");
      const prefix = INSIDE[module] ?? prefixOf(folder);
      expect(owners.get(prefix), `${prefix} is ${module}'s too`).toBeUndefined();
      owners.set(prefix, module);
      for (const id of Object.keys(read(join(folder, "en.json"))))
        expect(id.split(".")[0], `${id} in ${module}`).toBe(prefix);
    }
  });

  // FT-02 (ADR 0406): she never answers a spoken line with a line written for a demonstration.
  it("no catalogue holds Eris's sample answers", () => {
    for (const folder of found)
      for (const file of readdirSync(folder).filter((f) => f.endsWith(".json"))) {
        const catalog = read(join(folder, file));
        for (const gone of ["eris.talk.heard", "eris.talk.sample"])
          expect(Object.hasOwn(catalog, gone), `${folder}/${file}: ${gone}`).toBe(false);
      }
  });
});
