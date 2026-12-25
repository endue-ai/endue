// The fuzz targets (#927): one for each parser, where each starts, and what the recipe runs.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { SEEDS } from "../fuzz/seeds.mjs";
import { fuzz, NIGHTLY, TARGETS } from "./fuzz.mjs";
import { NIGHTLY as SANITIZED } from "./sanitized.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (path) => readFileSync(join(root, path), "utf8");

/** The parsers of bytes from outside, as the issue's table has them. */
const PARSERS = [
  "desk-ipc/src/wire.rs",
  "desk-web/src/wire.rs",
  "desk-web/src/file_urls.rs",
  "desk-core/src/manifest.rs",
  "desk-app-host/src/manifest.rs",
  "desk-update/src/manifest.rs",
  "desk-sys/src/net/sse/parse.rs",
  "desk-sys/src/net/proxy/pac.rs",
  "desk-sys/src/proc/conpty.rs",
  "desk-surface/src/native/lines.rs",
  "desk-core/src/local_agents/lines.rs",
  "desk-core/src/exif_location.rs",
  "desk-compositor/src/theme/css.rs",
  "desk-compositor/src/theme/tokens.rs",
  "desk-compositor/src/input/keymap/{parse,chord}.rs",
].map((path) => `crates/${path}`);

/** Runs the recipe on a host with `toolchains`, where the command `fails` or not. */
function ran(args, { toolchains = [`${NIGHTLY}-aarch64-apple-darwin`], fails = false } = {}) {
  const printed = [];
  const commands = [];
  const written = [];
  const copied = [];
  const code = fuzz(args, {
    installed: () => toolchains,
    copy: (from, to) => copied.push([from, to]),
    write: (path) => written.push(path),
    run(command, words, env) {
      commands.push({ line: [command, ...words].join(" "), env });
      return !fails;
    },
    print: (line) => printed.push(line),
  });
  return { code, commands, written, copied, printed: printed.join("\n") };
}

test("every parser has a target, with seeds and a program that hands it the bytes", () => {
  assert.deepEqual(Object.values(TARGETS), PARSERS);
  for (const parser of PARSERS) {
    const [before, names, after] = parser.split(/[{}]/);
    for (const name of names?.split(",") ?? [""])
      assert.ok(existsSync(join(root, `${before}${name}${after ?? ""}`)), parser);
  }
  const names = Object.keys(TARGETS).sort();
  assert.deepEqual(Object.keys(SEEDS).sort(), names);
  assert.deepEqual(
    readdirSync(join(root, "fuzz/src/bin")).sort(),
    names.map((n) => `${n}.rs`),
  );
  for (const [target, parser] of Object.entries(TARGETS)) {
    assert.ok(SEEDS[target].length > 1 && SEEDS[target].every((seed) => seed.length), target);
    const crate = parser.split("/")[1].replaceAll("-", "_");
    assert.ok(read(`fuzz/src/bin/${target}.rs`).includes(`${crate}::fuzzing::`), target);
  }
});

test("a target runs for its seconds from its seeds, with the one nightly", () => {
  const { code, commands, written, copied } = ran(["event_stream", "5"]);
  assert.equal(code, 0);
  assert.deepEqual(copied, [["Cargo.lock", "fuzz/Cargo.lock"]], "the desk's own versions");
  assert.equal(written.length, SEEDS.event_stream.length);
  const [{ line, env }] = commands;
  assert.equal(commands.length, 1);
  assert.match(line, new RegExp(`^cargo \\+${NIGHTLY} run --release `));
  for (const words of [
    "--manifest-path fuzz/Cargo.toml",
    "--target-dir target/fuzz",
    "--bin event_stream",
    "-max_total_time=5",
    "-timeout=10",
  ])
    assert.ok(line.includes(` ${words} `), `${words} in ${line}`);
  for (const path of written) assert.ok(path.startsWith("target/fuzz/corpus/event_stream/"), path);
  assert.match(env.RUSTFLAGS, /--cfg fuzzing /);
  assert.match(ran(["keys"]).commands[0].line, / -max_total_time=60 /);
});

test("bytes a parser fails on fail it, and it says where they are", () => {
  const { code, printed } = ran(["keys", "1"], { fails: true });
  assert.equal(code, 1);
  assert.match(printed, /target\/fuzz\/keys-/);
});

test("without a target it lists them", () => {
  const { code, commands, printed } = ran([]);
  assert.equal(code, 0);
  assert.deepEqual(commands, []);
  for (const target of Object.keys(TARGETS))
    assert.match(printed, new RegExp(`^ +${target} `, "m"));
});

test("a target that is not there is refused with the list", () => {
  for (const target of ["nothing", "toString"]) {
    const { code, commands, printed } = ran([target, "1"]);
    assert.equal(code, 1);
    assert.deepEqual(commands, []);
    assert.match(printed, new RegExp(`no target ${target}`));
    for (const name of Object.keys(TARGETS)) assert.match(printed, new RegExp(`^ +${name} `, "m"));
  }
});

test("seconds that are no number are refused", () => {
  for (const seconds of ["0", "-1", "1.5", "a"]) {
    const { code, commands, printed } = ran(["keys", seconds]);
    assert.equal(code, 1);
    assert.deepEqual(commands, []);
    assert.ok(printed.includes(seconds));
  }
});

test("a nightly that is not installed is named with the command that adds it, and nothing runs", () => {
  const { code, commands, written, printed } = ran(["keys"], { toolchains: ["stable"] });
  assert.equal(code, 1);
  assert.deepEqual([...commands, ...written], []);
  assert.match(
    printed,
    new RegExp(`^ +rustup toolchain install ${NIGHTLY} --profile minimal$`, "m"),
  );
});

test("the nightly is the sanitizers', and its date is in no other place", () => {
  assert.equal(NIGHTLY, SANITIZED);
  for (const path of ["justfile", "docs/qa/TESTING.md", "fuzz/Cargo.toml", "fuzz/README.md"])
    assert.doesNotMatch(read(path), /nightly-\d/, path);
});

test("fuzz/ is a workspace of its own, which no gate builds", () => {
  assert.match(read("fuzz/Cargo.toml"), /^\[workspace\]$/m);
  const justfile = read("justfile");
  assert.match(justfile, /^fuzz \*args:\n {4}node scripts\/fuzz\.mjs "\$@"$/m);
  assert.equal(justfile.match(/fuzz\.mjs/g)?.length, 1);
});
