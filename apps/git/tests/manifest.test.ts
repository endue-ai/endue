import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";

const root = join(import.meta.dirname, "../../..");
const folder = join(root, "apps/git");
const appSpec = join(root, "specs/app/v0");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

function manifestValidator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  // The manifest references the item, view and connector specs, which reference it back.
  for (const spec of ["app/v0", "item/v0", "view/v0", "connector/v0"]) {
    const dir = join(appSpec, "../..", spec);
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".schema.json"))
      .sort())
      ajv.addSchema(readJson(join(dir, name)) as object);
  }
  const validate = ajv.getSchema("https://endue.ai/specs/app/v0/app.schema.json");
  if (!validate) throw new Error("cannot compile app.schema.json");
  return validate;
}

const manifest = () => readJson(join(folder, "app.json")) as AppManifest;

const COMMANDS = [
  "status",
  "state",
  "refresh",
  "stage",
  "unstage",
  "discard",
  "discard-patch",
  "restore-patch",
  "commit",
  "log",
  "diff",
  "fetch",
  "pull",
  "push",
  "checkout",
  "branches",
  "visit",
  "cancel",
  "commits",
  "diff-text",
  "stash",
  "stash-pop",
  "stash-drop",
  "discard-files",
  "restore-files",
].map((name) => `endue.git.${name}`);

describe("app.json", () => {
  it("is a UI app that runs only the git program and opens one center surface", () => {
    const validate = manifestValidator();
    const git = manifest();
    expect(validate(git), JSON.stringify(validate.errors)).toBe(true);
    expect(git.entry).toBe("ui/index.html");
    expect(existsSync(join(folder, git.entry ?? "missing"))).toBe(true);
    expect(git).toMatchObject({ id: "endue.git", name: "Git", kind: "ui" });
    expect(git.surfaces).toEqual([
      { id: "main", title: "Git", titleMessage: "title", placement: "center" },
    ]);
    expect(git.permissions).toEqual([
      { permission: "proc:spawn", commands: ["git"] },
      {
        permission: "cmd:invoke",
        ids: [
          "desk.files.open",
          "desk.palette.pick",
          "desk.buffers.open",
          "desk.buffers.update",
          "endue.git.discard-patch",
          "endue.git.discard-files",
          "desk.apps.open",
        ],
      },
    ]);
  });

  it("contributes every operation as a command, one key and its settings", () => {
    const { contributes } = manifest();
    expect(contributes?.commands?.map((c) => c.id)).toEqual(COMMANDS);
    for (const command of contributes?.commands ?? []) expect(command.title).toMatch(/^Git: /);
    expect(contributes?.keys).toEqual([{ key: "Mod+Shift+G", command: "endue.git.status" }]);
    expect(Object.keys(contributes?.settings ?? {})).toEqual([
      "endue.git.log-count",
      "endue.git.diff-context",
      "endue.git.sign-off",
      "endue.git.pull-rebase",
      "endue.git.confirm",
      "endue.git.recent-max",
    ]);
    expect(contributes?.settings?.["endue.git.confirm"]).toMatchObject({
      kind: "boolean",
      default: true,
    });
  });

  it("keeps a separate undoable command for each kind of discard", () => {
    const commands = manifest().contributes?.commands ?? [];
    const byId = (id: string) => commands.find((c) => c.id === id);
    expect(byId("endue.git.discard-patch")?.undo).toBe("endue.git.restore-patch");
    expect(byId("endue.git.restore-patch")).toBeDefined();
    expect(byId("endue.git.discard-patch")?.agent).toBe(true);
    expect(byId("endue.git.discard")?.undo).toBeUndefined();
    expect(byId("endue.git.discard")?.irreversible).not.toBe(true);
    expect(byId("endue.git.discard-files")?.undo).toBe("endue.git.restore-files");
    expect(byId("endue.git.stash-drop")?.irreversible).toBe(true);
  });

  it("keeps every source file under 400 lines", () => {
    const ui = join(folder, "ui");
    for (const name of readdirSync(ui)) {
      const text = readFileSync(join(ui, name), "utf8");
      const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
      expect(lines, name).toBeLessThanOrEqual(400);
    }
  });
});
