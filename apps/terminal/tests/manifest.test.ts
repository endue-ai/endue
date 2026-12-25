import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { canonical, DESK_KEYS } from "../ui/keys.js";
import { DEFAULTS, PREFIX, SHELLS } from "../ui/shell.js";

const root = join(import.meta.dirname, "../../..");
const folder = join(root, "apps/terminal");
const appSpec = join(root, "specs/app/v0");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

function manifestValidator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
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

describe("app.json", () => {
  it("is a UI app that runs the shells in a PTY, notifies and keeps desk buffers", () => {
    const validate = manifestValidator();
    const terminal = manifest();
    expect(validate(terminal), JSON.stringify(validate.errors)).toBe(true);
    expect(terminal).toMatchObject({ id: "endue.terminal", name: "Terminal", kind: "ui" });
    expect(terminal.entry).toBe("ui/index.html");
    expect(existsSync(join(folder, terminal.entry ?? "missing"))).toBe(true);
    expect(terminal.surfaces).toEqual([
      { id: "main", title: "Terminal", titleMessage: "title", placement: "center" },
    ]);
    expect(terminal.permissions).toEqual([
      { permission: "proc:spawn", commands: SHELLS, pty: true },
      { permission: "ui:notify" },
      { permission: "shell:open", schemes: ["http", "https", "mailto"] },
      // Its buffers, and the commands endue.terminal.event-commands names (ADR 0258).
      { permission: "cmd:invoke", ids: ["*"] },
      // Another program (the shell setting, endue.terminal.run): asked for, never held (ADR 0260).
      { permission: "proc:spawn", commands: ["*"], pty: true },
    ]);
  });

  it("contributes its commands, keys, display rule and settings under its own id", () => {
    const { contributes } = manifest();
    const commands = (contributes?.commands ?? []).map((c) => c.id);
    expect(commands).toEqual([
      "endue.terminal.new",
      "endue.terminal.focus",
      "endue.terminal.close",
      "endue.terminal.split",
      "endue.terminal.focus-pane",
      "endue.terminal.next",
      "endue.terminal.previous",
      "endue.terminal.clear",
      "endue.terminal.interrupt",
      "endue.terminal.restart",
      "endue.terminal.find",
      "endue.terminal.tabs",
      "endue.terminal.rename",
      "endue.terminal.run",
      "endue.terminal.sessions",
      "endue.terminal.output",
      "endue.terminal.send",
    ]);
    for (const key of contributes?.keys ?? []) expect(commands).toContain(key.command);
    expect(contributes?.display).toEqual([
      {
        match: { app: "endue.terminal" },
        area: "center",
        size: { columns: 1, rows: 1 },
        focus: true,
      },
    ]);
    for (const name of Object.keys(contributes?.settings ?? {})) {
      expect(name.startsWith(PREFIX)).toBe(true);
    }
    expect(Object.keys(contributes?.settings ?? {})).toHaveLength(19);
  });

  it("declares the settings for notifications, pastes and new tabs, with the defaults shell.js keeps", () => {
    const settings = manifest().contributes?.settings ?? {};
    expect(settings["endue.terminal.program-notify"]).toMatchObject({
      kind: "boolean",
      default: true,
    });
    expect(settings["endue.terminal.notify-after"]).toMatchObject({ kind: "integer", default: 10 });
    expect(settings["endue.terminal.paste-warning"]).toMatchObject({
      kind: "string",
      default: "auto",
      choices: ["auto", "always", "never"],
    });
    expect(settings["endue.terminal.new-tab-folder"]).toMatchObject({
      kind: "string",
      default: "current",
      choices: ["current", "setting"],
    });
  });

  it("declares program copies and event commands, with the defaults shell.js keeps (#319)", () => {
    const settings = manifest().contributes?.settings ?? {};
    expect(settings["endue.terminal.program-copy"]).toMatchObject({
      kind: "boolean",
      default: DEFAULTS.programCopy,
    });
    expect(settings["endue.terminal.event-commands"]).toMatchObject({
      kind: "object",
      default: DEFAULTS.eventCommands,
    });
  });

  it("binds only keys the terminal hands to the desk, so a shell cannot swallow them", () => {
    for (const binding of manifest().contributes?.keys ?? []) {
      for (const platform of ["mac", "linux", "windows"] as const) {
        const reach = DESK_KEYS.map((chord) => canonical(chord, platform));
        const key = (platform === "mac" && binding.mac) || binding.key;
        expect(reach, `${key} on ${platform}`).toContain(canonical(key, platform));
      }
    }
  });

  it("binds no key a text field selects with: they are desk-wide and would take it from every app", () => {
    // ⇧⌘← and its arrows select to the line's or the text's end on macOS, Control+Shift+← a word
    // elsewhere; the panes' keys are the terminal's own (keys.js PANE_KEYS, ADR 0783).
    const selecting = ["Left", "Right", "Up", "Down"].flatMap((arrow) => [
      `Mod+Shift+Arrow${arrow}`,
      `Mod+Arrow${arrow}`,
    ]);
    for (const binding of manifest().contributes?.keys ?? []) {
      for (const platform of ["mac", "linux", "windows"] as const) {
        const key = canonical((platform === "mac" && binding.mac) || binding.key, platform);
        const taken = selecting.map((chord) => canonical(chord, platform));
        expect(taken, `${key} on ${platform}`).not.toContain(key);
      }
    }
  });

  it("ships the vendored emulator its page loads", () => {
    for (const file of [
      "xterm.mjs",
      "xterm.css",
      "addon-fit.mjs",
      "addon-unicode11.mjs",
      "addon-search.mjs",
      "addon-web-links.mjs",
    ]) {
      expect(existsSync(join(folder, "ui/vendor", file)), file).toBe(true);
    }
    const page = readFileSync(join(folder, "ui/index.html"), "utf8");
    expect(page).toContain('"@endue-ai/app-sdk": "/_desk/app-sdk.js"');
    expect(page).toContain("./vendor/xterm.css");
    expect(page).toContain('id="search"');
  });
});
