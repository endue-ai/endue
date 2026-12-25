// The size of the app's files, with Inside's modules in their own folder.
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

describe("Inside's files", () => {
  it("files stay under 400 lines and the README under 40", () => {
    const modules = files("ui/inside").map((path) => path.split("/").at(-1));
    expect(modules).toEqual(
      expect.arrayContaining([
        "tensors.js",
        "parts.js",
        "stage.js",
        "gpu.js",
        "gl.js",
        "flat.js",
        "pace.js",
      ]),
    );
    for (const path of [...files("ui"), ...files("tests")].filter((p) => !p.endsWith(".gguf")))
      expect(lines(path), path).toBeLessThan(400);
    expect(lines(join(folder, "README.md"))).toBeLessThan(40);
  });
});
