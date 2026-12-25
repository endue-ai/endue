import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  ownMain,
  stale,
  suiteOf,
  suiteSource,
  suites,
  undeclared,
  writeSuites,
} from "./test-suites.mjs";

const folders = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** A repository with one crate, `desk-a`, whose tests/ holds `files`. */
function repository(files, manifest = '[package]\nname = "desk-a"\n') {
  const root = mkdtempSync(join(tmpdir(), "test-suites-"));
  folders.push(root);
  mkdirSync(join(root, "crates/desk-a/tests/common"), { recursive: true });
  mkdirSync(join(root, "examples"));
  writeFileSync(join(root, "crates/desk-a/Cargo.toml"), manifest);
  writeFileSync(join(root, "crates/desk-a/tests/common/mod.rs"), "");
  for (const file of files) writeFileSync(join(root, "crates/desk-a/tests", file), "");
  return root;
}
const SUITE = "crates/desk-a/tests/suites/suite.rs";
const modules = (source) => [...source.matchAll(/^mod (.+);$/gmu)].map(([, name]) => name);

test("a suite holds a crate's test files, as modules of one program", () => {
  const source = suiteSource(["fs", "fs_ops"]);
  assert.match(source, /^\/\/ GENERATED /u);
  assert.ok(
    source.endsWith('#[path = "../fs.rs"]\nmod fs;\n#[path = "../fs_ops.rs"]\nmod fs_ops;\n'),
  );
  // A file named a word Rust keeps for itself is still a module.
  assert.deepEqual(modules(suiteSource(["await", "type"])), ["r#await", "r#type"]);
});

test("a crate with too many files for one program has several, by the first letter", () => {
  assert.equal(suiteOf("desk-a", "zoo"), "suite");
  assert.equal(suiteOf("desk-core", "app_processes"), "suite_a");
  assert.equal(suiteOf("desk-core", "brain"), "suite_b");
  assert.equal(suiteOf("desk-core", "dnd"), "suite_b");
  assert.equal(suiteOf("desk-core", "z"), "suite_t");
  // No file is left out for its name, though none begins so today.
  assert.equal(suiteOf("desk-core", "_first"), "suite_a");
});

test("a program with a main of its own is in no suite", () => {
  const manifest = [
    '[package]\nname = "desk-a"',
    '[[test]]\nname = "fs"\nrequired-features = ["fs"]',
    '[[test]]\nname = "practice"\nharness = false',
    '[[bench]]\nname = "compose"\nharness = false',
  ].join("\n\n");
  assert.deepEqual([...ownMain(manifest)], ["practice"]);
  const root = repository(["fs.rs", "practice.rs", "notes.md"], manifest);
  assert.deepEqual(modules(suites(root)[SUITE]), ["fs"]);
});

test("what is stale is told, then written", () => {
  const root = repository(["b.rs", "a.rs"]);
  assert.deepEqual(stale(root), [SUITE]);
  assert.deepEqual(writeSuites(root), [SUITE]);
  assert.deepEqual(modules(readFileSync(join(root, SUITE), "utf8")), ["a", "b"]);
  assert.deepEqual(stale(root), []);
  // A new test file, and a suite nothing is in any more.
  writeFileSync(join(root, "crates/desk-a/tests/c.rs"), "");
  const left = "crates/desk-a/tests/suites/suite_z.rs";
  writeFileSync(join(root, left), "");
  assert.deepEqual(stale(root), [SUITE, left]);
  writeSuites(root);
  assert.deepEqual(readdirSync(join(root, "crates/desk-a/tests/suites")), ["suite.rs"]);
  assert.deepEqual(modules(readFileSync(join(root, SUITE), "utf8")), ["a", "b", "c"]);
});

test("a suite its crate does not declare as one is told", () => {
  const root = repository(["a.rs"]);
  const [said] = undeclared(root);
  assert.match(said, /^crates\/desk-a\/Cargo\.toml: /u);
  const table = '[[test]]\nname = "suite"\npath = "tests/suites/suite.rs"\ntest = false\n';
  assert.ok(said.includes(table), said);
  const declared = repository(["a.rs"], `[package]\nname = "desk-a"\n\n${table}`);
  assert.deepEqual(undeclared(declared), []);
  // Without `test = false` cargo would run its tests a second time.
  const twice = repository(
    ["a.rs"],
    `[package]\nname = "desk-a"\n\n${table.replace("test = false\n", "")}`,
  );
  assert.equal(undeclared(twice).length, 1);
});

test("every test file of the repository is in a suite, and its crate declares it", () => {
  assert.deepEqual(stale(), [], "run `node scripts/test-suites.mjs` and commit what it writes");
  assert.deepEqual(undeclared(), []);
  assert.ok(Object.keys(suites()).length > 40);
});
