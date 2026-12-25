// The licence texts a package ships (scripts/package-cli-licenses): complete for every system while the
// lockfiles say what they say now, so a dependency's update without its text is caught before a release.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { readPin } from "./cef-fetch.mjs";
import { NOTICES, packagerConfig } from "./cef-package/config.mjs";

const FOLDER = fileURLToPath(new URL("package-cli-licenses", import.meta.url));
const PACKAGER = new URL("../desktop/desk/shell/packager/packager.json", import.meta.url);
const TARGETS = [
  "aarch64-apple-darwin",
  "x86_64-apple-darwin",
  "x86_64-pc-windows-msvc",
  "x86_64-unknown-linux-gnu",
];

function python(...args) {
  const program = process.platform === "win32" ? "python" : "python3";
  const env = { ...process.env, PYTHONPATH: FOLDER, PYTHONUTF8: "1" };
  const ran = spawnSync(program, ["-B", ...args], { encoding: "utf8", env });
  assert.equal(ran.status, 0, `${args[0]}: ${ran.error ?? ran.stderr}`);
}

describe("package notices", () => {
  it("finds a crate's text, its revision's or an npm package's, and refuses to go without", () => {
    python(join(FOLDER, "test_archive.py"));
  });

  it("has every text of the CLI", () => {
    python("-c", "from notices import notices; notices()");
  });

  it("ships them in every package", () => {
    const base = JSON.parse(readFileSync(PACKAGER, "utf8"));
    const paths = { binaries: "/b", out: "/o", stage: "/stage", cef: "/cef", dist: "/dist" };
    const ships = { src: join("/stage", NOTICES), target: `licenses/${NOTICES}` };
    for (const target of TARGETS) {
      const what = { base, pin: readPin(), target, version: "0.9.0", paths };
      const all = packagerConfig(what).resources;
      assert.deepEqual(
        all.filter((one) => one.target === ships.target),
        [ships],
        target,
      );
    }
  });

  for (const target of TARGETS)
    it(`has every text of the app for ${target}`, (t) => {
      const folder = mkdtempSync(join(tmpdir(), "desk-notices-"));
      t.after(() => rmSync(folder, { recursive: true, force: true }));
      const out = join(folder, "notices.txt");
      python(join(FOLDER, "app.py"), "--target", target, "--out", out);
      const text = readFileSync(out, "utf8");
      const [index] = text.split("-".repeat(80));
      for (const one of ["cef ", "wgpu ", "winit ", "rusqlite ", "yaml "])
        assert.match(index, new RegExp(`^${one}\\d`, "mu"), `${one}is listed`);
      // Each number the index names is there once below it.
      const named = new Set(index.match(/\[\d+\]/gu));
      const below = text.slice(index.length).match(/^\[\d+\]$/gmu);
      assert.deepEqual(below, [...named]);
      assert.doesNotMatch(index, /licenses\/|\/Users\/|\/home\//u);
    });
});
