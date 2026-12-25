#!/usr/bin/env node
// sanitized: the tests of the crates that call the OS, under the address and the thread sanitizer
// (#926).
//
//   node scripts/sanitized.mjs             (just test-sanitized)
//   node scripts/sanitized.mjs --planted   each sanitizer catches the fault planted for it
//
// A sanitizer needs a nightly compiler, and the standard library built with it. Cargo is given a
// target so that build scripts and macros, which run in the compiler, are built without it.

import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const NIGHTLY = "nightly-2026-12-07";

const CRATES = ["desk-sys", "desk-surface", "desk-computer", "desk-compositor"];
/** `caught` is what a sanitizer ends with when it finds its fault in scripts/sanitized/planted. */
const SANITIZERS = [
  { name: "address", caught: /^SUMMARY: AddressSanitizer: heap-use-after-free.*$/m },
  { name: "thread", caught: /^SUMMARY: ThreadSanitizer: data race.*$/m },
];

/**
 * The recipe.
 * @param {string[]} args
 * @param {{
 *   system: string,
 *   installed: () => string[],
 *   run: (command: string, args: string[], options: { env: Record<string, string>, show?: boolean }) =>
 *     { passed: boolean, said: string },
 *   print: (line: string) => void,
 * }} host `installed` are the parts of the nightly that rustup has; `run` answers with what the
 *   command printed, or shows it
 * @returns {number} the exit code
 */
export function sanitized(args, { system, installed, run, print }) {
  if (system !== "darwin-arm64") {
    print(`sanitized: this runs on macOS on Apple silicon only, and this is ${system}`);
    return 1;
  }
  if (!installed().includes("rust-src")) {
    print(
      "sanitized: the nightly compiler or its sources are not here. Add them, then run this again:",
    );
    print(`  rustup toolchain install ${NIGHTLY} --profile minimal --component rust-src`);
    return 1;
  }
  /** Runs cargo with everything built for `sanitizer`. */
  const cargo = (/** @type {string} */ sanitizer, /** @type {string[]} */ words, show = false) =>
    run(
      "cargo",
      [
        ...[`+${NIGHTLY}`, ...words, "-Z", "build-std", "--target", "aarch64-apple-darwin"],
        ...["--target-dir", `target/sanitized/${sanitizer}`],
      ],
      { env: { RUSTFLAGS: `-Zsanitizer=${sanitizer}` }, show },
    );

  const packages = CRATES.flatMap((crate) => ["-p", crate]);
  const manifest = ["--manifest-path", "scripts/sanitized/planted/Cargo.toml"];
  const failed = SANITIZERS.filter(({ name, caught }) => {
    if (!args.includes("--planted")) {
      const words = ["test", ...packages, "--all-features", "--tests", "--no-fail-fast"];
      return !cargo(name, words, true).passed;
    }
    const { said } = cargo(name, ["run", ...manifest, "--bin", name]);
    const summary = caught.exec(said)?.[0];
    print(summary ? `sanitized: ${name} caught its fault. ${summary}` : said);
    return !summary;
  });
  for (const { name } of failed) print(`sanitized: the ${name} run does not pass`);
  return failed.length ? 1 : 0;
}

const path = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === path) {
  const root = resolve(dirname(path), "..");
  process.exitCode = sanitized(process.argv.slice(2), {
    system: `${process.platform}-${process.arch}`,
    installed: () =>
      spawnSync("rustup", ["component", "list", "--installed", "--toolchain", NIGHTLY], {
        cwd: root,
        encoding: "utf8",
      }).stdout.split("\n"),
    run(command, args, { env, show = false }) {
      const { status, stdout, stderr } = spawnSync(command, args, {
        cwd: root,
        env: { ...process.env, ...env },
        encoding: "utf8",
        stdio: show ? "inherit" : "pipe",
      });
      return { passed: status === 0, said: `${stdout ?? ""}${stderr ?? ""}` };
    },
    print: (line) => console.error(line),
  });
}
