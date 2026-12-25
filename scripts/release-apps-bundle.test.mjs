// The official bundle's file limit (specs/market/v0 OfficialBundle, ADR 0861) at bake and verify.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BUNDLE_MAX, bake, readList, verify } from "./release-apps.mjs";

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const temp = (name) => {
  const dir = mkdtempSync(join(tmpdir(), `release-apps-bundle-${name}-`));
  dirs.push(dir);
  return dir;
};

// Git kept off the user's and the system's config, writing only the team's identity.
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const IDENTITY = ["-c", "user.name=endue-team", "-c", "user.email=team@endue.ai"];
const git = (cwd, ...args) =>
  execFileSync("git", [...IDENTITY, ...args], { cwd, env: ENV, encoding: "utf8" });

const manifest = (id) => {
  const app = { id, name: `App ${id}`, version: "0.1.0", kind: "ui", entry: "ui/index.html" };
  return `${JSON.stringify(app, null, 2)}\n`;
};

/** An app folder whose bundle holds `count` files, plus a test and a dot file it leaves out. */
function app(root, folder, count) {
  const files = {
    [`apps/${folder}/app.json`]: manifest(`endue.${folder}`),
    [`apps/${folder}/ui/index.html`]: "<!doctype html>\n",
    [`apps/${folder}/tests/a.test.ts`]: "test\n",
    [`apps/${folder}/.gitignore`]: "node_modules\n",
  };
  for (let i = 1; i < count; i += 1)
    files[`apps/${folder}/ui/parts/p${String(i).padStart(4, "0")}.js`] = `export default ${i};\n`;
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), data);
  }
}

const listed = (...folders) =>
  folders.map((folder) => ({ id: `endue.${folder}`, folder, groups: [] }));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const only = (dir) => JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]), "utf8"));

/** Write `bytes` into a new folder as `<id>-<sha256>.desk-app`; returns the folder. */
function byDigest(id, bytes) {
  const dir = temp("hand");
  writeFileSync(join(dir, `${id}-${sha256(bytes)}.desk-app`), bytes);
  return dir;
}

// One throwaway repository for every case: apps of 501, 2,000 and 2,001 files.
let root;
before(() => {
  root = temp("repo");
  git(root, "init", "-q", "-b", "main");
  app(root, "five", 501);
  app(root, "full", 2000);
  app(root, "over", 2001);
  git(root, "add", "-A");
  git(root, "commit", "-q", "--no-gpg-sign", "-m", "fixture");
});

describe("release-apps: an OfficialBundle's files", () => {
  it("verify takes a bundle of 501 files and of 2,000", () => {
    for (const [folder, count] of [
      ["five", 501],
      ["full", 2000],
    ]) {
      const out = temp(folder);
      bake({ root, list: listed(folder), out });
      assert.equal(Object.keys(only(out).files).length, count, "tests and dot files left out");
      assert.deepEqual(verify(out), [`endue.${folder}`]);
    }
  });

  it("verify refuses a bundle of 2,001 files", () => {
    const out = temp("full");
    bake({ root, list: listed("full"), out });
    const bundle = only(out);
    bundle.files["ui/parts/extra.js"] = Buffer.from("export default 0;\n").toString("base64");
    const dir = byDigest("endue.full", Buffer.from(JSON.stringify(bundle)));
    assert.throws(() => verify(dir), /endue\.full.*not an OfficialBundle.*2000/u);
  });

  it("bake refuses an app of 2,001 files and names it", () => {
    for (const list of [listed("over"), listed("five", "over")]) {
      const out = temp("over");
      assert.throws(() => bake({ root, list, out }), /endue\.over.*2001 files.*2000/u);
      assert.deepEqual(readdirSync(out), [], "a bundle was written");
    }
  });

  it("verify still refuses a bundle over 16 MiB and a file that is not a bundle", () => {
    const big = Buffer.alloc(BUNDLE_MAX + 1, 32);
    assert.throws(() => verify(byDigest("endue.big", big)), /endue\.big.*over the limit/u);
    const junk = byDigest("endue.junk", Buffer.from("not json"));
    assert.throws(() => verify(junk), /not an OfficialBundle/u);
    const empty = byDigest("endue.empty", Buffer.from(JSON.stringify({ format: "desk-app/1" })));
    assert.throws(() => verify(empty), /not an OfficialBundle/u);
  });

  it("the twenty-nine real bundles pass verify", () => {
    const out = temp("real");
    bake({ list: readList(), out });
    const ids = readList()
      .map((a) => a.id)
      .sort();
    assert.equal(ids.length, 29);
    assert.deepEqual(verify(out), ids);
  });
});
