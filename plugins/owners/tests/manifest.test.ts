import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { PluginManifest } from "../../../packages/bridge/src/index";
import { READERS } from "../lib/index.js";

const root = join(import.meta.dirname, "../../..");
const folder = join(root, "plugins/owners");
const lib = join(folder, "lib");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

function manifestValidator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  // The manifest references the item, view and connector specs, which reference it back.
  for (const spec of ["plugin/v0", "item/v0", "view/v0", "connector/v0"]) {
    const dir = join(root, "specs", spec);
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".schema.json"))
      .sort())
      ajv.addSchema(readJson(join(dir, name)) as object);
  }
  const validate = ajv.getSchema("https://endue.ai/specs/plugin/v0/plugin.schema.json");
  if (!validate) throw new Error("cannot compile plugin.schema.json");
  return validate;
}

/** Every file under `dir`, as an absolute path. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const modules = () => files(lib).filter((path) => path.endsWith(".js"));

/** The specifiers a module imports and re-exports, and those its JSDoc types import. */
const specifiers = (source: string) => [
  ...[...source.matchAll(/^(?:import|export)\s+(?:[\w*\s{},$]+\s+from\s+)?"([^"]+)"/gm)].map(
    (m) => m[1] ?? "",
  ),
  ...[...source.matchAll(/\bimport\(\s*"([^"]+)"\s*\)/g)].map((m) => m[1] ?? ""),
];

describe("plugin.json", () => {
  it("is endue.owners, a library: no entry, surfaces, contributions or permissions", () => {
    const validate = manifestValidator();
    const owners = readJson(join(folder, "plugin.json")) as PluginManifest;
    expect(validate(owners), JSON.stringify(validate.errors)).toBe(true);
    expect(owners).toMatchObject({ id: "endue.owners", kind: "library" });
    for (const field of ["entry", "surfaces", "contributes", "permissions", "autoload"])
      expect(owners, field).not.toHaveProperty(field);
  });
});

describe("lib/", () => {
  it("lib/ is plain code that spawns nothing", () => {
    expect(modules().map((path) => relative(lib, path))).toContain("index.js");
    for (const file of modules()) {
      const source = readFileSync(file, "utf8");
      const name = relative(lib, file).split(sep).join("/");
      for (const specifier of specifiers(source)) {
        expect(specifier, `${name} imports ${specifier}`).toMatch(/^\.\.?\//);
        const target = resolve(dirname(file), specifier);
        expect(relative(lib, target).startsWith(".."), `${name}: ${specifier}`).toBe(false);
        expect(statSync(target).isFile(), `${name} imports ${specifier}`).toBe(true);
      }
      expect(source, name).not.toMatch(/plugin-sdk|@endue-ai\//);
      expect(source, name).not.toMatch(/\bbridge\b|\.call\(|proc\.spawn|\bfetch\b/);
      expect(source, name).not.toMatch(/child_process|\brequire\(|\bimport\(\s*[^"\s]/);
    }
  });

  it("no reader asks for another process's environment", () => {
    for (const file of modules())
      expect(readFileSync(file, "utf8"), file).not.toMatch(/\benviron\b/);
    const asked = { pids: [1, 2], port: 3000, folder: "/tmp/app" };
    for (const readers of Object.values(READERS))
      for (const [name, reader] of Object.entries(readers))
        for (const args of [reader.args(asked), reader.args({ ...asked, pids: [] })]) {
          const ps = reader.program.endsWith("/ps");
          for (const arg of args) {
            // -e and -E (macOS), and e among BSD options without a dash (Linux): ps prints it then.
            expect(arg, `${name} ${arg}`).not.toMatch(/^-[A-Za-z]*[eE][A-Za-z]*$/);
            if (ps) expect(arg, `${name} ${arg}`).not.toMatch(/^[A-Za-z]*[eE][A-Za-z]*$/);
            expect(arg, `${name} ${arg}`).not.toMatch(/environ|\benv\b/);
          }
        }
  });
});

describe("files", () => {
  it("every file stays under 400 lines and the README under 40", () => {
    const lines = (path: string) => readFileSync(path, "utf8").trimEnd().split("\n").length;
    const found = files(folder);
    expect(found.length).toBeGreaterThan(10);
    for (const path of found) expect(lines(path), relative(folder, path)).toBeLessThan(400);
    expect(lines(join(folder, "README.md"))).toBeLessThan(40);
  });
});
