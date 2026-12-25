// The tests under the sanitizers (#926): what the recipe runs, and when it runs nothing.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { NIGHTLY, sanitized } from "./sanitized.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (path) => readFileSync(join(root, path), "utf8");

const CRATES = ["desk-sys", "desk-surface", "desk-computer", "desk-compositor"];
const FREED = "SUMMARY: AddressSanitizer: heap-use-after-free address.rs:8 in main";
const RACED = "SUMMARY: ThreadSanitizer: data race thread.rs:10 in count";

/** Runs the recipe on a host, where a command whose line has `fails` in it fails and prints `says`. */
function ran({ args = [], system = "darwin-arm64", parts = ["rust-src"], fails, says } = {}) {
  const printed = [];
  const commands = [];
  const code = sanitized(args, {
    system,
    installed: () => parts,
    run(command, words, { env }) {
      const line = [command, ...words].join(" ");
      commands.push({ line, env });
      return { passed: !(fails && line.includes(fails)), said: says?.(line) ?? "" };
    },
    print: (line) => printed.push(line),
  });
  return { code, commands, printed: printed.join("\n") };
}

test("it runs the four crates' tests under each sanitizer, with the one nightly", () => {
  const { code, commands } = ran();
  assert.equal(code, 0);
  assert.deepEqual(
    commands.map(({ env }) => env.RUSTFLAGS),
    ["-Zsanitizer=address", "-Zsanitizer=thread"],
  );
  for (const [at, name] of ["address", "thread"].entries()) {
    const { line } = commands[at];
    assert.match(line, new RegExp(`^cargo \\+${NIGHTLY} test `));
    const crates = [...line.matchAll(/ -p (\S+)/g)].map(([, crate]) => crate);
    assert.deepEqual(crates, CRATES);
    for (const words of [
      "--all-features",
      "--tests",
      "-Z build-std",
      "--target aarch64-apple-darwin",
      `--target-dir target/sanitized/${name}`,
    ])
      assert.ok(line.includes(` ${words}`), `${words} in ${line}`);
    // What is ignored in `just test` needs a person's machine.
    assert.doesNotMatch(line, /ignored/);
  }
});

test("the nightly's date is in the script alone", () => {
  assert.match(NIGHTLY, /^nightly-\d{4}-\d\d-\d\d$/);
  for (const path of ["justfile", "docs/qa/TESTING.md", "rust-toolchain.toml"])
    assert.doesNotMatch(read(path), /nightly-\d/, path);
  assert.equal(read("scripts/sanitized.mjs").match(/\d{4}-\d\d-\d\d/g)?.length, 1);
});

test("a sanitizer that does not pass fails it, and the other still runs", () => {
  const { code, commands, printed } = ran({ fails: "target/sanitized/address" });
  assert.equal(code, 1);
  assert.equal(commands.length, 2);
  assert.match(printed, /address/);
  assert.doesNotMatch(printed, /thread/);
});

test("a nightly that is not installed is named with the command that adds it, and nothing runs", () => {
  // Without its sources the standard library cannot be built: the same command adds them.
  for (const parts of [[], ["cargo-aarch64-apple-darwin", "rustc-aarch64-apple-darwin"]]) {
    const { code, commands, printed } = ran({ parts });
    assert.equal(code, 1);
    assert.deepEqual(commands, []);
    const add = `rustup toolchain install ${NIGHTLY} --profile minimal --component rust-src`;
    assert.ok(printed.split("\n").some((line) => line.trim() === add));
  }
});

test("on another system than macOS on Apple silicon it says so and runs nothing", () => {
  for (const system of ["linux-arm64", "win32-x64", "darwin-x64"]) {
    const { code, commands, printed } = ran({ system });
    assert.equal(code, 1);
    assert.deepEqual(commands, []);
    assert.match(printed, /macOS on Apple silicon/);
  }
});

test("--planted passes only when each planted fault is caught", () => {
  const planted = (freed, raced) =>
    ran({
      args: ["--planted"],
      fails: "cargo",
      says: (line) => (line.includes("--bin address") ? freed : raced),
    });

  const { code, commands, printed } = planted(`==1==\n${FREED}\n`, `==1==\n${RACED}\n`);
  assert.equal(code, 0);
  assert.ok(printed.includes(FREED) && printed.includes(RACED), printed);
  assert.deepEqual(
    commands.map(({ line, env }) => [line.match(/--bin (\S+)/)?.[1], env.RUSTFLAGS]),
    [
      ["address", "-Zsanitizer=address"],
      ["thread", "-Zsanitizer=thread"],
    ],
  );
  for (const { line } of commands)
    assert.match(
      line,
      new RegExp(`^cargo \\+${NIGHTLY} run .*scripts/sanitized/planted/Cargo.toml`),
    );

  // One that does not build, or runs to its end, or finds something else, is not caught.
  for (const [freed, raced] of [
    [FREED, ""],
    ["", RACED],
    [FREED, "error: could not compile"],
    [RACED, FREED],
  ])
    assert.equal(planted(freed, raced).code, 1, `${freed} | ${raced}`);
});

test("just test-sanitized runs it with its arguments, and just test does not", () => {
  const justfile = read("justfile");
  assert.match(justfile, /^test-sanitized \*args:\n {4}node scripts\/sanitized\.mjs "\$@"$/m);
  assert.equal(justfile.match(/sanitized\.mjs/g)?.length, 1);
});
