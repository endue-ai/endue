#!/usr/bin/env node
// fuzz: a search for bytes that a parser of the desk's panics on, or does not end with (#927).
//
//   node scripts/fuzz.mjs                        the targets (just fuzz)
//   node scripts/fuzz.mjs <target> [seconds]     one target (just fuzz <target> <seconds>)
//
// A target is a program of fuzz/, a Cargo workspace of its own: libFuzzer, and what must hold for any
// bytes given to one parser. libFuzzer needs a nightly compiler, which makes a program count what runs
// of it. Everything it makes is in target/fuzz.

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SEEDS } from "../fuzz/seeds.mjs";

export const NIGHTLY = "nightly-2026-12-07";

/** @type {Record<string, string>} each target, and the parser it is for */
export const TARGETS = {
  desk_socket: "crates/desk-ipc/src/wire.rs",
  page_message: "crates/desk-web/src/wire.rs",
  file_range: "crates/desk-web/src/file_urls.rs",
  app_manifest: "crates/desk-core/src/manifest.rs",
  hosted_manifest: "crates/desk-app-host/src/manifest.rs",
  update_manifest: "crates/desk-update/src/manifest.rs",
  event_stream: "crates/desk-sys/src/net/sse/parse.rs",
  proxy_answer: "crates/desk-sys/src/net/proxy/pac.rs",
  console_output: "crates/desk-sys/src/proc/conpty.rs",
  native_lines: "crates/desk-surface/src/native/lines.rs",
  agent_lines: "crates/desk-core/src/local_agents/lines.rs",
  picture: "crates/desk-core/src/exif_location.rs",
  theme_value: "crates/desk-compositor/src/theme/css.rs",
  theme_tokens: "crates/desk-compositor/src/theme/tokens.rs",
  keys: "crates/desk-compositor/src/input/keymap/{parse,chord}.rs",
};

/** How a program is built for libFuzzer: each branch and comparison tells it that it ran. */
const COVERAGE = ["level=4", "inline-8bit-counters", "pc-table", "trace-compares"].map(
  (what) => `-Cllvm-args=-sanitizer-coverage-${what}`,
);
const RUSTFLAGS = ["--cfg fuzzing -Zsanitizer=address -Cpasses=sancov-module", ...COVERAGE].join(
  " ",
);

/**
 * The recipe.
 * @param {string[]} args
 * @param {{
 *   installed: () => string[],
 *   copy: (from: string, to: string) => void,
 *   write: (path: string, bytes: string | Buffer) => void,
 *   run: (command: string, args: string[], env: Record<string, string>) => boolean,
 *   print: (line: string) => void,
 * }} host `installed` are the toolchains rustup has; `run` answers whether the command passed
 * @returns {number} the exit code
 */
export function fuzz([target, seconds = "60"], { installed, copy, write, run, print }) {
  const list = Object.entries(TARGETS).map(([name, parser]) => `  ${name.padEnd(16)}${parser}`);
  if (target === undefined) {
    print("fuzz: just fuzz <target> <seconds>, with one of these targets:");
    for (const line of list) print(line);
    return 0;
  }
  if (!Object.hasOwn(TARGETS, target)) {
    print(`fuzz: there is no target ${target}. There are:`);
    for (const line of list) print(line);
    return 1;
  }
  if (!/^[1-9]\d*$/.test(seconds)) {
    print(`fuzz: ${seconds} is not a number of seconds`);
    return 1;
  }
  if (!installed().some((name) => name.startsWith(NIGHTLY))) {
    print("fuzz: the nightly compiler is not here. Add it, then run this again:");
    print(`  rustup toolchain install ${NIGHTLY} --profile minimal`);
    return 1;
  }
  // The desk's own versions of what its parsers use.
  copy("Cargo.lock", "fuzz/Cargo.lock");
  const made = "target/fuzz";
  const corpus = `${made}/corpus/${target}`;
  for (const [n, seed] of SEEDS[target].entries()) write(`${corpus}/seed-${n}`, seed);
  const cargo = [`+${NIGHTLY}`, "run", "--release", "--manifest-path", "fuzz/Cargo.toml"];
  const program = ["--target-dir", made, "--target", "host-tuple", "--bin", target];
  const limits = [`-max_total_time=${seconds}`, "-max_len=16384", "-timeout=10"];
  const said = [`-artifact_prefix=${made}/${target}-`, "-print_final_stats=1"];
  if (run("cargo", [...cargo, ...program, "--", corpus, ...limits, ...said], { RUSTFLAGS }))
    return 0;
  print(
    `fuzz: ${target} did not pass. Any bytes that broke it are in ${made}/${target}-*: keep them`,
  );
  print(`as a case of the tests of ${TARGETS[target]}, with the fix.`);
  return 1;
}

const path = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === path) {
  const root = resolve(dirname(path), "..");
  process.exitCode = fuzz(process.argv.slice(2), {
    installed() {
      const { stdout } = spawnSync("rustup", ["toolchain", "list"], { encoding: "utf8" });
      return stdout?.split("\n") ?? [];
    },
    copy: (from, to) => copyFileSync(join(root, from), join(root, to)),
    write(name, bytes) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), bytes);
    },
    run: (command, args, env) =>
      spawnSync(command, args, { cwd: root, env: { ...process.env, ...env }, stdio: "inherit" })
        .status === 0,
    print: (line) => console.error(line),
  });
}
