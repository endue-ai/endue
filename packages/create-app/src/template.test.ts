import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { AppManifest } from "@endue-ai/bridge";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { renderApp } from "./template";

const root = join(import.meta.dirname, "../../..");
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

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split("\\").join("/"))
    .sort();
}

const manifestOf = (files: Record<string, string>) =>
  JSON.parse(files["app.json"] ?? "null") as AppManifest;

describe("renderApp", () => {
  const validate = manifestValidator();

  it("writes a manifest that specs/app v0 accepts", () => {
    const files = renderApp({ id: "example.my-app", name: "My app" });
    const manifest = manifestOf(files);
    expect(validate(manifest), JSON.stringify(validate.errors)).toBe(true);
    expect(manifest).toEqual({
      id: "example.my-app",
      name: "My app",
      version: "0.1.0",
      kind: "ui",
      entry: "ui/index.html",
      surfaces: [
        {
          id: "main",
          title: "My app",
          placement: "center",
          window: { size: { width: 480, height: 360 }, opens: "canvas" },
        },
      ],
      contributes: { commands: [{ id: "example.my-app.count", title: "My app: count" }] },
    });
  });

  it("says how the window opens, and shows the other way (ADR 0226)", () => {
    const files = renderApp({ id: "example.my-app", name: "My app" });
    const out = manifestOf(files);
    const [surface] = out.surfaces ?? [];
    if (surface) surface.window = { ...surface.window, opens: "out" };
    expect(validate(out), JSON.stringify(validate.errors)).toBe(true);
    const readme = files["README.md"] ?? "";
    expect(readme).toContain("## Its window");
    expect(readme).toContain('`"canvas"`, on the desk, or `"out"`, in');
    expect(readme).toContain("`DESK_APP_WINDOWS=example.my-app`");
  });

  it("writes a manifest that can grow commands and keys under its own id (ADR 0017)", () => {
    const files = renderApp({ id: "example.my-app", name: "My app" });
    const manifest = {
      ...manifestOf(files),
      contributes: {
        commands: [{ id: "example.my-app.hello", title: "Say hello" }],
        keys: [{ key: "Mod+Shift+H", command: "example.my-app.hello" }],
      },
    };
    expect(validate(manifest)).toBe(true);
  });

  it("keeps a description when one is given", () => {
    const files = renderApp({ id: "example.notes", name: "Notes", description: "Notes." });
    const manifest = manifestOf(files);
    expect(validate(manifest)).toBe(true);
    expect(manifest.description).toBe("Notes.");
  });

  it("lays out the same files as examples/app-hello-ui", () => {
    const files = renderApp({ id: "example.my-app", name: "My app" });
    expect(Object.keys(files).sort()).toEqual(filesUnder(join(root, "examples/app-hello-ui")));
    expect(files).toHaveProperty(manifestOf(files).entry ?? "ui/index.html");
  });

  it("loads the SDK through the import map endue serves", () => {
    const files = renderApp({ id: "example.my-app", name: "My app" });
    expect(files["ui/index.html"]).toContain('"@endue-ai/app-sdk": "/_desk/app-sdk.js"');
    expect(files["ui/index.html"]).toContain('<script type="module" src="./main.js"></script>');
    expect(files["ui/main.js"]).toContain('import { defineUiApp } from "@endue-ai/app-sdk";');
  });

  it("keeps the app apart from its page, so its one test runs it on the SDK test host", () => {
    const files = renderApp({ id: "example.my-app", name: "My app" });
    expect(files["ui/main.js"]).toContain('import { app } from "./app.js";');
    expect(files["ui/main.js"]).toContain("defineUiApp(app);");
    // Only main.js imports the SDK: the page's import map resolves it, and tests import app.js.
    expect(files["ui/app.js"]).not.toContain("@endue-ai/app-sdk");
    expect(files["ui/app.js"]).toMatch(/ctx\.commands\.on\(`\$\{ctx\.appId\}\.count`/);
    const test = files["tests/app.test.js"] ?? "";
    expect(test).toContain('import { createTestHost } from "@endue-ai/app-sdk/testing";');
    expect(test).toContain('import { app } from "../ui/app.js";');
  });

  it("escapes the name in the entry page", () => {
    const files = renderApp({ id: "example.tags", name: "<Tags> & co" });
    expect(files["ui/index.html"]).toContain("<title>&lt;Tags&gt; &amp; co</title>");
    expect(files["ui/index.html"]).not.toContain("<Tags>");
    expect(manifestOf(files).name).toBe("<Tags> & co");
  });

  it("names the id and the app in the README", () => {
    const files = renderApp({ id: "example.my-app", name: "My app" });
    expect(files["README.md"]).toMatch(/^# My app\n/);
    expect(files["README.md"]).toContain("`example.my-app`");
  });
});
