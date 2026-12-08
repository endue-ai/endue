import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BASELINE, compare, count, scan } from "./cast-lint.mjs";

test("count finds each cast to a number", () => {
  assert.equal(count("let x = a as u32;"), 1);
  assert.equal(count("(a as f64 * b as f32) as i64 as usize"), 4);
  assert.equal(count("let n = len\n        as u16;"), 1);
  assert.equal(count("fn f(a: &'static str) { g('\\'', b as u8) }"), 1);
});

test("a cast to another type, a renamed import and a word that only starts so are not casts", () => {
  assert.equal(count("use a::b as c; let p = q as *const u8; let s = t as Size;"), 0);
  assert.equal(count("let alias = u32::MAX; let x = a as u32x4;"), 0);
});

test("a cast in a comment or a string is not counted", () => {
  assert.equal(count("// a as u32\n/// b as u32\nlet x = 1; // c as u32"), 0);
  assert.equal(count("/* a as u32 /* nested as u32 */ still as u32 */ d as u64"), 1);
  assert.equal(count(`f("a as u32", "\\" as u8", b"c as u32", b'"', e as u32)`), 1);
  assert.equal(count(`f(r"a as u32\\", r#"b as "u32" "#, br##"c as u8 "# "##, e as u32)`), 1);
});

test("a cast in a test is not counted", () => {
  assert.equal(count("a as u32;\n#[cfg(test)]\nmod tests {\n  fn t() { { b as u32 } }\n}\n"), 1);
  assert.equal(count('#[cfg(test)]\n#[path = "x.rs"]\nmod tests;\nfn f() { b as u32 }'), 1);
  assert.equal(count("#[cfg(all(test, unix))]\nfn helper() { a as u32 }\nfn f() { b as u8 }"), 1);
  assert.equal(count("#[cfg(not(test))]\nfn f() { b as u8 }"), 1);
  assert.equal(count("#[test]\nfn t() { a as u32; }"), 0);
});

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), "cast-lint-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

test("scan adds up each crate's sources, the shell's too, without their tests", () => {
  const root = tree({
    "crates/desk-one/Cargo.toml": "",
    "crates/desk-one/src/lib.rs": "a as u32",
    "crates/desk-one/src/deep/b.rs": "a as u32; b as u8",
    "crates/desk-one/src/tests.rs": "a as u32",
    "crates/desk-one/src/b_tests.rs": "a as u32",
    "crates/desk-one/src/tests/c.rs": "a as u32",
    "crates/desk-one/tests/c.rs": "a as u32",
    "crates/desk-two/Cargo.toml": "",
    "crates/desk-two/src/lib.rs": "fn f() {}",
    "crates/compat/desk-old/Cargo.toml": "",
    "crates/compat/desk-old/src/main.rs": "a as i64",
    "desktop/desk/shell/Cargo.toml": "",
    "desktop/desk/shell/src/main.rs": "a as i32; b as i32",
  });
  assert.deepEqual(scan(root), {
    "crates/compat/desk-old": 1,
    "crates/desk-one": 3,
    "crates/desk-two": 0,
    "desktop/desk/shell": 2,
  });
});

test("a cast more in a listed crate fails, naming the crate and both counts", () => {
  const problems = compare({ "crates/desk-one": 4 }, { "crates/desk-one": 3 });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /crates\/desk-one: 4 .*3/);
});

test("a cast less asks for the lower count", () => {
  const problems = compare({ "crates/desk-one": 2 }, { "crates/desk-one": 3 });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /crates\/desk-one: 2 .*3.*--update/);
});

test("a crate the list lacks, and one listed that is gone, fail", () => {
  assert.match(compare({ "crates/new": 0 }, {})[0], /crates\/new.*--update/);
  assert.match(compare({}, { "crates/gone": 0 })[0], /crates\/gone.*--update/);
});

test("a crate at its count passes", () => {
  assert.deepEqual(compare({ a: 3, b: 0 }, { a: 3, b: 0 }), []);
});

test("the list is of this repository's crates, each at its count", () => {
  assert.deepEqual(compare(scan(), JSON.parse(readFileSync(BASELINE, "utf8"))), []);
});
