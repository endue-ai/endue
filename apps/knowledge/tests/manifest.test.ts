import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { lintApp } from "../../../scripts/ui-lint.mjs";
import { COMMAND_IDS, SEARCH_KINDS } from "../ui/commands.js";
import { DEFAULTS, MANAGE, READ, WRITE } from "../ui/kinds.js";
import { catalog } from "./english";

const root = join(import.meta.dirname, "../../..");
const folder = join(root, "apps/knowledge");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const manifest = () => readJson(join(folder, "app.json")) as AppManifest;

function validator(id: string) {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  for (const spec of ["app/v0", "item/v0", "view/v0", "connector/v0"]) {
    const dir = join(root, "specs", spec);
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".schema.json"))
      .sort())
      ajv.addSchema(readJson(join(dir, name)) as object);
  }
  const validate = ajv.getSchema(id);
  if (!validate) throw new Error(`cannot compile ${id}`);
  return validate;
}

describe("app.json", () => {
  it("is a valid UI app, off until turned on, that reads only the sessions connector", () => {
    const validate = validator("https://endue.ai/specs/app/v0/app.schema.json");
    const app = manifest();
    expect(validate(app), JSON.stringify(validate.errors)).toBe(true);
    expect(existsSync(join(folder, app.entry ?? "missing"))).toBe(true);
    expect(app).toMatchObject({ id: "endue.knowledge", kind: "ui", autoload: true });
    expect(app.permissions).toEqual([
      READ,
      MANAGE,
      WRITE,
      { permission: "cmd:invoke", ids: ["desk.files.open"] },
    ]);
  });

  it("declares the commands the app handles; the three read-only ones are agent tools", () => {
    const commands = manifest().contributes?.commands ?? [];
    expect(commands.map((c) => c.id)).toEqual(COMMAND_IDS);
    const tools = commands.filter((c) => c.agent);
    expect(tools.map((c) => c.id)).toEqual([
      "endue.knowledge.search",
      "endue.knowledge.related",
      "endue.knowledge.note",
    ]);
    for (const tool of tools) {
      expect(tool.readOnly).toBe(true);
      expect((tool.args as { required?: unknown }).required).toBeUndefined();
    }
    type Args = { properties: { kinds: { items: { enum: string[] } } } };
    const search = commands[3]?.args as Args | undefined;
    const kinds = search?.properties.kinds.items.enum;
    expect(kinds).toEqual(SEARCH_KINDS);
  });

  it("declares the settings the app reads, with its defaults", () => {
    const settings = manifest().contributes?.settings ?? {};
    for (const [key, value] of Object.entries(DEFAULTS))
      expect(
        (settings as Record<string, { default: unknown }>)[`endue.knowledge.${key}`]?.default,
      ).toBe(value);
  });

  it("uses theme tokens only", () => {
    expect(lintApp("knowledge")).toEqual([]);
  });

  it("has its catalogs in the desk's six languages, and its titles are its English messages", () => {
    const app = manifest() as AppManifest & { messages?: string };
    expect(app.messages).toBe("messages");
    expect(readdirSync(join(folder, "messages")).sort()).toEqual(
      ["de", "en", "fr", "ja", "ko", "zh"].map((l) => `${l}.json`),
    );
    const english = catalog("en");
    const titled = [app.surfaces?.[0], ...(app.contributes?.commands ?? [])] as Array<{
      title: string;
      titleMessage?: string;
    }>;
    for (const entry of titled) expect(english[entry.titleMessage as string]).toBe(entry.title);
  });
});
