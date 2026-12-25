// The size of the app's files.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const folder = join(import.meta.dirname, "..");
const lines = (path: string) => readFileSync(path, "utf8").trimEnd().split("\n").length;

/** Every file under a folder of the app, by its path. */
const files = (dir: string): string[] =>
  readdirSync(join(folder, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

describe("the app's files", () => {
  it("files stay under 400 lines and the README under 40", () => {
    const modules = files("ui/measure").map((path) => path.split("/").at(-1));
    expect(modules).toEqual(expect.arrayContaining(["prompts.json", "record.schema.json"]));
    expect(modules.filter((name) => name?.endsWith(".js")).length).toBeGreaterThan(3);
    for (const path of [...files("ui"), ...files("tests")])
      expect(lines(path), path).toBeLessThan(400);
    expect(lines(join(folder, "README.md"))).toBeLessThan(40);
  });
});
