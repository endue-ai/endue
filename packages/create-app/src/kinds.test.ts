import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppManifest } from "@endue-ai/bridge";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { main, USAGE } from "./cli";
import { KINDS, type TemplateKind } from "./kinds";
import { renderApp } from "./template";

const root = join(import.meta.dirname, "../../..");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

// app.schema.json references the item, view and connector schemas, which reference it back.
function manifestValidator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  for (const folder of ["app/v0", "item/v0", "view/v0", "connector/v0"]) {
    const dir = join(root, "specs", folder);
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".schema.json"))
      .sort())
      ajv.addSchema(readJson(join(dir, name)) as object);
  }
  const validate = ajv.getSchema("https://endue.ai/specs/app/v0/app.schema.json");
  if (!validate) throw new Error("cannot compile app.schema.json");
  return validate;
}

const kinds = Object.keys(KINDS) as TemplateKind[];

describe("the kinds", () => {
  const validate = manifestValidator();

  it("are ui, logic, connector, view, policy and theme, one entry each", () => {
    expect(kinds).toEqual(["ui", "logic", "connector", "view", "policy", "theme"]);
  });

  it("scaffolds a visualization as a UI app with documented agent tools", () => {
    const files = renderApp({
      id: "local.revenue",
      name: "Revenue <2026>",
      preset: "visualization",
    });
    const manifest = JSON.parse(files["app.json"] ?? "null") as AppManifest;
    expect(validate(manifest), JSON.stringify(validate.errors)).toBe(true);
    expect(manifest.kind).toBe("ui");
    expect(manifest.contributes?.commands?.map(({ id, agent }) => ({ id, agent }))).toEqual([
      { id: "local.revenue.get-data", agent: true },
      { id: "local.revenue.set-data", agent: true },
    ]);
    expect(files["ui/index.html"]).toContain("Revenue &lt;2026&gt;");
    expect(Object.keys(files).every((path) => !path.endsWith(".rs"))).toBe(true);
  });

  it.each(kinds)("%s: a manifest of that kind that specs/app v0 accepts, and one test", (kind) => {
    const files = renderApp({ id: "example.my-app", name: "My app", kind });
    const manifest = JSON.parse(files["app.json"] ?? "null") as AppManifest;
    expect(validate(manifest), JSON.stringify(validate.errors)).toBe(true);
    expect(manifest.kind).toBe(kind);
    expect(manifest.id).toBe("example.my-app");
    const tests = Object.keys(files).filter((path) => path.startsWith("tests/"));
    expect(tests).toHaveLength(1);
    expect(tests[0]).toMatch(/^tests\/[a-z-]+\.test\.(js|ts|json)$/);
    expect(files["README.md"]).toContain("app test");
  });

  it.each(kinds)("%s: the usage names it", (kind) => {
    expect(USAGE).toContain(kind);
  });

  it.each(kinds)("%s: --kind writes the folder and prints how to test it", async (kind) => {
    const cwd = mkdtempSync(join(tmpdir(), "create-app-kinds-"));
    const out: string[] = [];
    const io = {
      cwd,
      out: (line: string) => out.push(line),
      err: (line: string) => out.push(line),
    };
    expect(await main([`my-${kind}`, "--kind", kind], io)).toBe(0);
    const manifest = readJson(join(cwd, `my-${kind}`, "app.json")) as AppManifest;
    expect(manifest).toMatchObject({ id: `local.my-${kind}`, kind });
    expect(out).toContain("  endue app test .");
    expect(out.join("\n").includes(cwd)).toBe(false);
  });
});
