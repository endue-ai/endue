import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { TARGETS } from "./check-targets.mjs";
import { missingTools } from "./doctor.mjs";
import { INSTALL, OWN_MAIN, testRust } from "./test-rust.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (path) => readFileSync(join(root, path), "utf8");

/** What it ran on a machine with or without nextest; `fails` answers a command's exit code, or no failure. */
function ran({ nextest = true, left = [], fails = () => false } = {}) {
  const lines = [];
  const kept = [];
  const printed = [];
  const code = testRust({
    nextest: () => nextest,
    suites: () => left,
    run(command, args) {
      const line = [command, ...args].join(" ");
      lines.push(line);
      return Number(fails(line));
    },
    keep: (args) => kept.push(args.join(" ")),
    print: (line) => printed.push(line),
  });
  return { code, lines, kept, printed };
}

test("nextest runs every suite at once, then cargo the programs with a main of their own", () => {
  const { code, lines, printed } = ran();
  assert.equal(code, 0);
  assert.deepEqual(lines, [
    "cargo nextest run --lib --bins --examples --test suite* --all-features",
    "cargo test --all-features --bench compose --test computer_tasks --test practice",
  ]);
  assert.deepEqual(printed, []);
});

test("a build that passed leaves its dependencies to the next worktree, whatever its tests said", () => {
  const built = "test --no-run --lib --bins --examples --test suite* --all-features";
  assert.deepEqual(ran().kept, [built]);
  const nextest = (code) => ({ fails: (line) => line.includes("nextest") && code });
  assert.deepEqual(ran(nextest(100)).kept, [built]);
  assert.equal(ran(nextest(100)).code, 1);
  assert.deepEqual(ran(nextest(101)).kept, [], "nothing was built");
  assert.deepEqual(ran({ left: ["a suite"] }).kept, []);
});

test("a failure in either fails it, and the other still runs", () => {
  for (const part of ["nextest", "--bench"]) {
    const { code, lines } = ran({ fails: (line) => line.includes(part) });
    assert.equal(code, 1, part);
    assert.equal(lines.length, 2, part);
  }
});

test("a suite its crate does not declare stops it before anything is compiled", () => {
  const { code, lines, printed } = ran({ left: ["crates/desk-a/Cargo.toml: declare the suite"] });
  assert.equal(code, 1);
  assert.deepEqual(lines, []);
  assert.match(printed[0], /desk-a.*declare/u);
});

test("without nextest cargo runs the same tests, and it says how to add it", () => {
  const { code, lines, printed } = ran({ nextest: false });
  assert.equal(code, 0);
  assert.deepEqual(lines, ["cargo test --all-targets --all-features"]);
  assert.equal(printed.length, 1);
  assert.ok(printed[0].includes(INSTALL));
  assert.equal(ran({ nextest: false, fails: () => true }).code, 1);
});

test("every program with a main of its own is one cargo runs, and nextest leaves out", () => {
  // The members `cargo test` takes by itself: the shell's are `just check-shell`'s.
  const [, members] = /^default-members = \[([^\]]*)\]/mu.exec(read("Cargo.toml"));
  const globs = [...members.matchAll(/"([^"]+)"/gu)].map(([, member]) => `${member}/Cargo.toml`);
  const listed = execFileSync("git", ["ls-files", "-z", "--", ...globs], { cwd: root });
  const manifests = listed.toString().split("\0").filter(Boolean);
  assert.ok(manifests.length > 40, "the members' manifests");
  const own = { bench: new Set(), test: new Set() };
  for (const manifest of manifests) {
    for (const table of read(manifest).split(/^(?=\[)/mu)) {
      if (!/^harness\s*=\s*false/mu.test(table)) continue;
      const [, kind] = /^\[\[(\w+)\]\]/u.exec(table);
      const [, name] = /^name\s*=\s*"([^"]+)"/mu.exec(table);
      own[kind].add(name);
    }
  }
  assert.deepEqual(
    { bench: [...own.bench].sort(), test: [...own.test].sort() },
    { bench: OWN_MAIN.bench, test: OWN_MAIN.test },
  );
  const [, filter] = /^default-filter = "(.*)"$/mu.exec(read(".config/nextest.toml"));
  const left = [...filter.matchAll(/binary\(=(\w+)\)/gu)].map(([, name]) => name);
  assert.match(filter, /^not \(/u);
  assert.deepEqual(left.sort(), OWN_MAIN.test);
});

test("a dependency has the same debug info whatever is built", () => {
  // Left to cargo, a crate only a macro needs has none, until a program that is built needs it too:
  // the second command of `just test-rust` then compiled wasmtime and desk-core again.
  const [, table] = /^\[profile\.dev\.package\."\*"\]\n((?:.+\n)+)/mu.exec(read("Cargo.toml"));
  assert.match(table, /^debug = "line-tables-only"$/mu);
});

test("just doctor names cargo-nextest when it is missing", () => {
  const here = { cargoDeny: () => true, targets: () => TARGETS };
  const said = missingTools({ ...here, nextest: () => false });
  assert.equal(said.length, 1);
  assert.match(said[0], /^doctor: cargo-nextest /u);
  assert.ok(said[0].includes(INSTALL), said[0]);
});
