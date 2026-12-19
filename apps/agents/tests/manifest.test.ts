import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";

const root = join(import.meta.dirname, "../../..");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const manifest = readJson(join(root, "apps/agents/app.json")) as AppManifest;

function manifestValidator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  for (const spec of ["app/v0", "item/v0", "view/v0", "connector/v0", "memory/v0"]) {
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

describe("app.json", () => {
  it("is a UI app with a centre surface, off until the person opens it", () => {
    const validate = manifestValidator();
    expect(validate(manifest), JSON.stringify(validate.errors)).toBe(true);
    expect(manifest).toMatchObject({
      id: "endue.agents",
      kind: "ui",
      entry: "ui/index.html",
      autoload: true,
      surfaces: [{ id: "main", title: "Agents", placement: "center" }],
    });
  });

  it("ships catalogs in the desk's six languages, and its window and commands are titled from them", () => {
    expect(manifest.messages).toBe("messages");
    expect(readdirSync(join(root, "apps/agents/messages")).sort()).toEqual([
      "de.json",
      "en.json",
      "fr.json",
      "ja.json",
      "ko.json",
      "zh.json",
    ]);
    const en = readJson(join(root, "apps/agents/messages/en.json")) as Record<string, string>;
    const ko = readJson(join(root, "apps/agents/messages/ko.json")) as Record<string, string>;
    for (const one of [...(manifest.surfaces ?? []), ...(manifest.contributes?.commands ?? [])]) {
      const id = one.titleMessage as string;
      expect(en[id], one.id).toBe(one.title);
    }
    expect(ko["command.studio"]).toBe("에이전트: Studio");
  });

  it("asks for endue agents, local agents, links in answers, signing in and opening Local agents, and nothing more", () => {
    expect(manifest.permissions).toEqual([
      { permission: "studio:manage" },
      { permission: "agents:manage" },
      { permission: "shell:open", schemes: ["https"] },
      { permission: "cmd:invoke", ids: ["desk.account.sign-in", "desk.apps.open"] },
    ]);
    // The pair's button adds no command and no key (#1763).
    expect(manifest.contributes?.commands?.map((c) => c.id)).toEqual([
      "endue.agents.open",
      "endue.agents.new",
      "endue.agents.studio",
      "endue.agents.list",
    ]);
    expect(manifest.contributes?.keys).toBeUndefined();
  });

  it("opens from the palette through desk.apps.open, under its own endue.agents id", () => {
    expect(manifest.contributes?.commands).toEqual([
      expect.objectContaining({
        id: "endue.agents.open",
        runs: { command: "desk.apps.open", args: { app: "endue.agents" } },
      }),
      expect.objectContaining({ id: "endue.agents.new", title: "Agents: New agent", agent: true }),
      expect.objectContaining({ id: "endue.agents.studio", title: "Agents: Studio", agent: true }),
      expect.objectContaining({ id: "endue.agents.list", agent: true, readOnly: true }),
    ]);
    // An agent window's Studio board opens an agent's Studio here, not on endue.ai.
    expect(manifest.contributes?.commands?.[2]?.runs).toBeUndefined();
    // New agent is the app's own command, no alias: the desk sends it to the app's window.
    expect(manifest.contributes?.commands?.[1]).toMatchObject({ id: "endue.agents.new" });
    expect(manifest.contributes?.commands?.[1]?.runs).toBeUndefined();
    // A short description: every built-in app's text goes into one prompt (32000 characters).
    expect(manifest.description?.length ?? 0).toBeLessThan(200);
  });
});
