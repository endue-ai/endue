import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BASELINES, compare, lintSource, run } from "./icon-lint.mjs";

const lines = (source) => lintSource(source).map((f) => f.line);

describe("icon-lint", () => {
  it("counts an <svg> a page or a string writes", () => {
    const page = [
      '<desk-icon name="folder"></desk-icon>',
      '<button><svg viewBox="0 0 16 16"><path d="M1 1h14"/></svg></button>',
      "const tick = `<svg viewBox='0 0 24 24'></svg>`;",
    ].join("\n");
    assert.deepEqual(lines(page), [2, 3]);
  });

  it("counts an SVG a script makes with the DOM or a helper", () => {
    const script = [
      'const svg = document.createElementNS(NS, "svg");',
      'const path = document.createElementNS(NS, "path");',
      'const own = h("svg", { viewBox: "0 0 24 24" });',
      'const icon = el("desk-icon", { name: "play" });',
    ].join("\n");
    assert.deepEqual(lines(script), [1, 3]);
  });

  it("leaves a file's own drawing marked icon: own, on its line, the line before or the file", () => {
    const script = [
      'import { NS } from "./svg.js";',
      "// The week's chart. icon: own",
      'const chart = document.createElementNS(NS, "svg");',
      'const logo = `<svg viewBox="0 0 64 64"></svg>`; // icon: own: the service\'s logo',
      "draw(chart, logo);",
      'const bare = document.createElementNS(NS, "svg");',
    ].join("\n");
    assert.deepEqual(lines(script), [6]);
    assert.deepEqual(lines(`/* The star map. icon: own */\nconst s = '<svg></svg>';`), []);
    assert.deepEqual(lines(`<!-- icon: own: a diagram -->\n<svg></svg>`), []);
  });

  it("holds no target to a baseline: every page draws icons from the set", () => {
    const left = existsSync(BASELINES)
      ? readdirSync(BASELINES).filter((f) => f.endsWith(".json"))
      : [];
    assert.deepEqual(left, []);
  });

  it("fails above the baseline and only notes below it", () => {
    assert.match(compare("notes", 2, 1).problem, /notes: 2 icon\(s\) outside the set/);
    assert.match(compare("notes", 0, 1).note, /below the baseline's 1/);
    assert.deepEqual(compare("notes", 1, 1), {});
  });

  it("holds every target to its baseline, and --update writes it", () => {
    const root = mkdtempSync(join(tmpdir(), "icon-lint-"));
    const baselines = join(root, "baselines");
    mkdirSync(join(root, "apps/notes/ui"), { recursive: true });
    mkdirSync(baselines);
    writeFileSync(join(root, "apps/notes/ui/index.html"), "<svg></svg>\n");
    const quiet = console.error;
    console.error = () => {};
    try {
      assert.equal(run([], root, baselines), false);
      assert.equal(run(["--update"], root, baselines), true);
      assert.equal(run([], root, baselines), true);
    } finally {
      console.error = quiet;
    }
  });
});
