import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { main } from "./cli";

let cwd: string;
let out: string[];
let err: string[];

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "create-app-"));
  out = [];
  err = [];
});

const run = (...argv: string[]) =>
  main(argv, { cwd, out: (line) => out.push(line), err: (line) => err.push(line) });

const manifestIn = (dir: string) =>
  JSON.parse(readFileSync(join(dir, "app.json"), "utf8")) as Record<string, unknown>;

describe("main", () => {
  it("creates an app folder named after its argument", async () => {
    expect(await run("my-app")).toBe(0);
    const dir = join(cwd, "my-app");
    expect(manifestIn(dir)).toMatchObject({ id: "local.my-app", name: "My app" });
    expect(existsSync(join(dir, "ui/index.html"))).toBe(true);
    expect(err).toEqual([]);
    expect(out[0]).toBe("Created local.my-app.");
    expect(out).toContain("  endue app validate .");
    expect(out).toContain("  endue app test .");
    expect(out.join("\n").includes(dir)).toBe(false);
    expect(out.join("\n")).toContain("Change the id");
  });

  it("creates a Rust connector with --kind connector and prints the build before validate", async () => {
    expect(await run("my-notes", "--kind", "connector")).toBe(0);
    const dir = join(cwd, "my-notes");
    expect(manifestIn(dir)).toMatchObject({ id: "local.my-notes", kind: "connector" });
    expect(existsSync(join(dir, "src/lib.rs"))).toBe(true);
    expect(err).toEqual([]);
    const line = (text: string) => out.findIndex((l) => l.includes(text));
    const [target, build, validate] = [
      line("rustup target add wasm32-wasip2"),
      line("cargo build --release"),
      line("app validate"),
    ];
    expect(target).toBeGreaterThan(0);
    expect(build).toBeGreaterThan(target);
    expect(validate).toBeGreaterThan(build);
    expect(out[build]).toBe("  cargo build --release");
    expect(out.join("\n")).not.toContain("DESK_DEV_APPS");
  });

  it("creates a Rust logic app with --kind logic and prints build, validate and test", async () => {
    expect(await run("my-logic", "--kind", "logic")).toBe(0);
    const dir = join(cwd, "my-logic");
    expect(manifestIn(dir)).toMatchObject({ id: "local.my-logic", kind: "logic" });
    expect(existsSync(join(dir, "tests/greet.test.json"))).toBe(true);
    const line = (text: string) => out.findIndex((l) => l.includes(text));
    const [build, validate, test] = [
      line("cargo build --release"),
      line("app validate"),
      line("app test"),
    ];
    expect(build).toBeGreaterThan(0);
    expect(validate).toBeGreaterThan(build);
    expect(test).toBeGreaterThan(validate);
    expect(out.join("\n")).not.toContain("DESK_DEV_APPS");
  });

  it("prints a dev run for a view app, which needs no build", async () => {
    expect(await run("my-view", "--kind", "view")).toBe(0);
    const dir = join(cwd, "my-view");
    expect(manifestIn(dir)).toMatchObject({ id: "local.my-view", kind: "view" });
    expect(out.join("\n")).not.toContain("cargo build");
    expect(out.find((line) => line.includes("DESK_DEV_APPS="))).toContain('DESK_DEV_APPS="$PWD"');
  });

  it("checks and launches a folder with spaces using the current directory", async () => {
    expect(await run("my notes")).toBe(0);
    const dir = join(cwd, "my notes");
    expect(manifestIn(dir)).toMatchObject({ id: "local.my-notes", name: "My notes" });
    expect(out).toContain("  endue app validate .");
    expect(out).toContain('  DESK_DEV_APPS="$PWD" just --justfile "$DESK_REPO/justfile" dev');
  });

  it("takes the id, name and description from options", async () => {
    const code = await run(
      "notes",
      "--id",
      "example.notes",
      "--name",
      "Notes",
      "--description",
      "Notes.",
    );
    expect(code).toBe(0);
    expect(manifestIn(join(cwd, "notes"))).toMatchObject({
      id: "example.notes",
      name: "Notes",
      description: "Notes.",
    });
    expect(out.join("\n")).not.toContain("Change the id");
  });

  it("accepts an absolute folder and creates missing parents", async () => {
    const dir = join(cwd, "deep/er/tags");
    expect(await run(dir)).toBe(0);
    expect(manifestIn(dir)).toMatchObject({ id: "local.tags" });
  });

  it("fills an existing empty folder", async () => {
    mkdirSync(join(cwd, "empty"));
    expect(await run("empty")).toBe(0);
    expect(manifestIn(join(cwd, "empty"))).toMatchObject({ id: "local.empty" });
  });

  it("refuses a folder that is not empty and writes nothing", async () => {
    const dir = join(cwd, "taken");
    mkdirSync(dir);
    writeFileSync(join(dir, "notes.txt"), "mine");
    expect(await run("taken")).toBe(1);
    expect(readdirSync(dir)).toEqual(["notes.txt"]);
    expect(err.join("\n")).toContain("is not empty");
  });

  it("refuses a path that is a file", async () => {
    writeFileSync(join(cwd, "file"), "");
    expect(await run("file")).toBe(1);
    expect(err.join("\n")).toContain("is not a folder");
  });

  it("refuses an id the manifest schema would reject", async () => {
    expect(await run("notes", "--id", "Notes")).toBe(2);
    expect(existsSync(join(cwd, "notes"))).toBe(false);
    expect(err.join("\n")).toContain("id Notes");
  });

  it("refuses an empty name", async () => {
    expect(await run("notes", "--name", "")).toBe(2);
    expect(existsSync(join(cwd, "notes"))).toBe(false);
  });

  it.each([[[]], [["a", "b"]], [["a", "--kind", "nope"]], [["a", "--id"]]])(
    "prints the usage for %j",
    async (argv) => {
      expect(await run(...argv)).toBe(2);
      expect(err.join("\n")).toContain("usage: create-app <folder>");
      expect(readdirSync(cwd)).toEqual([]);
    },
  );

  it("prints the usage on --help", async () => {
    expect(await run("--help")).toBe(0);
    expect(out.join("\n")).toContain("usage: create-app <folder>");
  });
});
