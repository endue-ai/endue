// endue.system's manifest (ADR 0470): a built-in UI app that reads and controls the computer
// through system.*, offering agents every command, the state read only and what ends the person's
// work irreversible.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { ACTS, CHANGES, PREFIX } from "../ui/system.js";

const root = join(import.meta.dirname, "../../..");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const manifest = readJson(join(root, "apps/system/app.json")) as AppManifest;
const commands = manifest.contributes?.commands ?? [];
const command = (name: string) => commands.find((c) => c.id === `${PREFIX}${name}`);

describe("app.json", () => {
  it("validates and asks for system:read, system:control on every group and ui:notify", () => {
    const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
    for (const spec of ["app/v0", "item/v0", "view/v0", "connector/v0", "memory/v0"]) {
      const dir = join(root, "specs", spec);
      for (const name of readdirSync(dir)
        .filter((n) => n.endsWith(".schema.json"))
        .sort())
        ajv.addSchema(readJson(join(dir, name)) as object);
    }
    const validate = ajv.getSchema("https://endue.ai/specs/app/v0/app.schema.json");
    expect(validate?.(manifest), JSON.stringify(validate?.errors)).toBe(true);
    expect(manifest).toMatchObject({ id: "endue.system", kind: "ui", autoload: true });
    expect(manifest.permissions).toEqual([
      { permission: "system:read" },
      {
        permission: "system:control",
        groups: ["sound", "appearance", "display", "session", "power", "radios", "focus"],
      },
      { permission: "ui:notify" },
      { permission: "cmd:invoke", ids: ["desk.shortcuts.*"] },
    ]);
  });

  it("offers agents every command, described, the state read only", () => {
    for (const name of ["state", ...CHANGES, ...ACTS]) {
      expect(command(name)?.agent, name).toBe(true);
      expect(command(name)?.description?.length ?? 0, name).toBeGreaterThan(40);
    }
    // ADR 0471: the radios, the brightness, do-not-disturb, the awake hold and the panes.
    const more = ["radios", "wifi", "bluetooth", "brightness", "focus", "keep-awake"];
    for (const name of [...more, "allow-sleep", "open-settings"]) {
      expect(command(name)?.agent, name).toBe(true);
      expect(command(name)?.description?.length ?? 0, name).toBeGreaterThan(40);
    }
    // ADR 0900: a part of the screen, and a recording of 1 to 15 seconds.
    expect(command("screenshot")?.args).toHaveProperty("properties.region.required");
    expect(command("record")?.args).toMatchObject({
      properties: { seconds: { minimum: 1, maximum: 15 }, region: { type: "object" } },
    });
    // ADR 0660: the output, the input source, the media keys, and what answers with its pane.
    const devices = ["output", "input-source", "play-pause", "next", "previous"];
    const panes = ["keyboard-backlight", "night-shift", "true-tone", "low-power"];
    for (const name of [...devices, ...panes]) {
      expect(command(name)?.agent, name).toBe(true);
      expect(command(name)?.description?.length ?? 0, name).toBeGreaterThan(40);
    }
    // ADR 0900: a shortcut the person linked may do these, so none only reads.
    for (const name of [...panes, "bluetooth", "focus"]) {
      expect(command(name)?.readOnly, name).toBeUndefined();
      expect(command(name)?.description, name).toContain("shortcut");
    }
    expect(command("open-settings")?.args).toMatchObject({
      properties: {
        pane: { enum: ["wifi", "bluetooth", "displays", "focus", "sound", "keyboard", "battery"] },
      },
    });
    // Joining a network and pairing a device have no command: the pane is the way.
    expect(commands.some((c) => /join|pair|forget/.test(c.id))).toBe(false);
    expect(command("radios")?.readOnly).toBe(true);
    expect(command("state")?.readOnly).toBe(true);
    expect(command("restore")?.agent).toBeUndefined();
  });

  it("undoes a change with restore, and marks only what ends the person's work irreversible", () => {
    for (const name of CHANGES) expect(command(name)?.undo, name).toBe(`${PREFIX}restore`);
    const irreversible = commands.filter((c) => c.irreversible).map((c) => c.id);
    expect(irreversible).toEqual([`${PREFIX}restart`, `${PREFIX}shut-down`, `${PREFIX}log-out`]);
    // Unsaved work is lost: destructive, so no approval level lets it through (ADR 0464, 0470).
    for (const c of commands.filter((c) => c.irreversible))
      expect(c.risk, c.id).toBe("destructive");
  });
});
