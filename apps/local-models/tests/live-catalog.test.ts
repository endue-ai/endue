// The words the live readings add, in both languages, and the size of the app's files.
import "./english";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { REASONS } from "../ui/live/reading.js";
import { NAMES, STATES, UNITS } from "../ui/live/words.js";
import { catalog, manifest } from "./live-harness.js";

const folder = join(import.meta.dirname, "..");
const lines = (path: string) => readFileSync(path, "utf8").trimEnd().split("\n").length;

/** Every file under a folder of the app, by its path. */
function files(dir: string): string[] {
  return readdirSync(join(folder, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`],
  );
}

describe("the live readings' words and files", () => {
  it("the task's words are in the en and ko catalogs", () => {
    expect(manifest().messages).toBe("messages");
    const [en, ko] = [catalog("en"), catalog("ko")];
    expect(Object.keys(ko).sort()).toEqual(Object.keys(en).sort());

    const path = join(folder, "../../specs/app/v0/messages.schema.json");
    const validate = new Ajv2020({ strict: true }).compile(JSON.parse(readFileSync(path, "utf8")));
    for (const words of [en, ko])
      expect(validate(words), JSON.stringify(validate.errors)).toBe(true);

    // Every reason a reader gives, and every name, unit and state the view shows, is an id.
    expect(Object.keys(REASONS).length).toBeGreaterThan(5);
    for (const id of [...Object.values(REASONS), ...NAMES, ...UNITS, ...STATES]) {
      expect(en[id], id).toBeTruthy();
      expect(ko[id], id).toBeTruthy();
      expect(ko[id], id).not.toBe("");
    }
    for (const reason of Object.values(REASONS)) {
      expect(en[reason], reason).not.toMatch(/\d/);
      expect(ko[reason], reason).not.toMatch(/\d/);
    }
    // No module spells a reason of its own, and no word is left that nothing reads.
    const source = files("ui")
      .filter((name) => name.endsWith(".js"))
      .map((name) => readFileSync(join(folder, name), "utf8"))
      .join("\n")
      // The titles of the window and its commands are read from the manifest.
      .concat(readFileSync(join(folder, "app.json"), "utf8"));
    expect(source).not.toMatch(/missing: "(?!live\.missing\.)/);
    const read = new Set<string>([...Object.values(REASONS), ...NAMES, ...UNITS, ...STATES]);
    for (const id of Object.keys(en))
      expect(read.has(id) || source.includes(`"${id}"`), id).toBe(true);
  });

  it("files stay under 400 lines and the README under 40", () => {
    expect(files("ui/live").length).toBeGreaterThan(5);
    for (const name of [...files("ui"), ...files("tests")])
      expect(lines(join(folder, name)), name).toBeLessThan(400);
    expect(lines(join(folder, "README.md"))).toBeLessThan(40);
  });
});
