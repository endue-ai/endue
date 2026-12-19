import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { DEFAULTS, SETTING_KEYS } from "../ui/settings.js";

const root = join(import.meta.dirname, "../../..");
const folder = join(root, "apps/docker");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

function validator(id: string, specs: string[]) {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  for (const spec of specs) {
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

const manifest = () => readJson(join(folder, "app.json")) as AppManifest;

describe("app.json", () => {
  it("is a UI app that runs only the docker program and opens one center surface", () => {
    // The manifest references the item, view and connector specs, which reference it back.
    const validate = validator("https://endue.ai/specs/app/v0/app.schema.json", [
      "app/v0",
      "item/v0",
      "view/v0",
      "connector/v0",
    ]);
    const docker = manifest();
    expect(validate(docker), JSON.stringify(validate.errors)).toBe(true);
    expect(existsSync(join(folder, docker.entry ?? "missing"))).toBe(true);
    expect(docker).toMatchObject({ id: "endue.docker", name: "Docker", kind: "ui" });
    expect(docker.surfaces).toEqual([
      { id: "main", title: "Docker", titleMessage: "surface.main", placement: "center" },
    ]);
    expect(docker.permissions).toEqual([
      { permission: "proc:spawn", commands: ["docker"] },
      {
        permission: "cmd:invoke",
        ids: [
          "desk.palette.pick",
          "desk.buffers.open",
          "desk.buffers.update",
          "desk.files.open",
          "endue.terminal.run",
          // The header's Open Docker Studio (#1762), as the launcher opens an app.
          "desk.apps.open",
        ],
      },
      { permission: "ui:notify" },
      // A published port opens in the browser (the redesign, ADR 0114): web links only.
      { permission: "shell:open", schemes: ["http", "https"] },
    ]);
  });

  it("declares each command once with its title and description", () => {
    const { contributes } = manifest();
    const commands = contributes?.commands ?? [];
    expect(new Set(commands.map((c) => c.id)).size).toBe(commands.length);
    // What cannot be taken back, or runs an image's code, waits for the person when an agent asks.
    expect(contributes?.commands?.filter((c) => c.irreversible).map((c) => c.id)).toEqual(
      [
        // A shell runs what it is given inside a container; up and compose start or restart what a
        // Compose file describes, its mounts and privileges included.
        ...["kill", "remove", "shell", "run", "remove-image", "prune-images", "remove-volume"],
        ...["prune-volumes", "remove-network", "prune-networks", "up", "down", "compose-start"],
        ...["compose-restart", "prune"],
        // A build runs the Dockerfile's steps; a copy writes files on this computer or in a container.
        ...["build", "copy-out", "copy-in"],
      ].map((name) => `endue.docker.${name}`),
    );
    for (const command of commands) {
      expect(command.title).toMatch(/^Docker: /);
      expect(command.description?.length).toBeGreaterThan(10);
    }
    expect(contributes?.keys).toEqual([{ key: "Mod+Shift+K", command: "endue.docker.open" }]);
  });

  it("keeps its commands and keys while the header opens Docker Studio (#1762)", () => {
    const { contributes, permissions } = manifest();
    const invoked = (permissions ?? [])
      .filter((p) => p.permission === "cmd:invoke")
      .flatMap((p) => ("ids" in p ? p.ids : []));
    expect(invoked).toContain("desk.apps.open");
    expect(contributes?.commands?.map((c) => c.id.replace("endue.docker.", ""))).toEqual([
      ...["open", "refresh", "containers", "compose", "images", "volumes", "networks", "system"],
      ...["start", "stop", "restart", "pause", "unpause", "kill", "remove", "logs", "tail"],
      ...["inspect", "stats", "shell", "run", "pull", "remove-image", "prune-images"],
      ...["remove-volume", "prune-volumes", "remove-network", "prune-networks", "up", "down"],
      ...["compose-start", "compose-stop", "compose-restart", "compose-pull", "open-file"],
      ...["prune", "context", "cancel", "overview", "filter", "sort", "open-port", "history"],
      ...["build", "files", "copy-out", "copy-in", "view"],
    ]);
    expect(contributes?.keys).toEqual([{ key: "Mod+Shift+K", command: "endue.docker.open" }]);
  });

  it("gives every command's args a schema a desk can compile", () => {
    const ajv = new Ajv2020({ strict: true });
    for (const { id, args } of manifest().contributes?.commands ?? []) {
      expect(args).toBeDefined();
      expect(() => ajv.compile(args ?? {}), id).not.toThrow();
    }
  });

  it("declares the settings the app reads, with the same defaults", () => {
    const settings = manifest().contributes?.settings ?? {};
    expect(Object.keys(settings)).toEqual(SETTING_KEYS);
    const defaults = Object.values(DEFAULTS);
    expect(Object.values(settings).map((setting) => setting.default)).toEqual(defaults);
  });

  it("keeps every source file under 400 lines", () => {
    for (const dir of ["ui", "tests"]) {
      for (const name of readdirSync(join(folder, dir))) {
        const text = readFileSync(join(folder, dir, name), "utf8");
        const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
        expect(lines, name).toBeLessThanOrEqual(400);
      }
    }
  });
});
