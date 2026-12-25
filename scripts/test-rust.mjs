#!/usr/bin/env node
// test-rust: the Rust workspace's tests, all but the CEF shell's (`just test-rust`).
//
// cargo-nextest starts every test as a process of its own, those of all programs at once, by the
// settings in .config/nextest.toml, and takes the files in tests/ as suites, a program or a few for
// each crate (scripts/test-suites.mjs). Without it cargo runs the same tests, only slower: a program
// for each file, one after another.

import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { undeclared, writeSuites } from "./test-suites.mjs";
import { giveBuild } from "./warm-target.mjs";

export const INSTALL = "brew install cargo-nextest, or cargo install --locked cargo-nextest";

/** The programs with a main of their own: nextest cannot list what they check, so cargo runs them. */
export const OWN_MAIN = { bench: ["compose"], test: ["computer_tasks", "practice"] };

/** What nextest exits with when everything was built and a test failed; another code is no build. */
const TESTS_FAILED = 100;

/** Whether this machine has cargo-nextest. */
export const hasNextest = () => spawnSync("cargo", ["nextest", "--version"]).status === 0;

/**
 * The recipe.
 * @param {{
 *   nextest: () => boolean,
 *   suites: () => string[],
 *   run: (command: string, args: string[]) => number,
 *   keep: (args: string[]) => void,
 *   print: (line: string) => void,
 * }} host `suites` brings them up to date and answers what is left to do by hand, `run` the command's
 *   exit code; `keep` has the dependencies of `cargo <args>` for the next worktree
 * @returns {number} the exit code
 */
export function testRust({ nextest, suites, run, keep, print }) {
  if (!nextest()) {
    print(`test-rust: one program after another, for cargo-nextest is not here (${INSTALL})`);
    return run("cargo", ["test", "--all-targets", "--all-features"]) === 0 ? 0 : 1;
  }
  const left = suites();
  for (const line of left) print(`test-rust: ${line}`);
  if (left.length > 0) return 1;
  // A suite is not among `--tests`: cargo leaves it alone until it is named.
  const targets = ["--lib", "--bins", "--examples", "--test", "suite*"];
  const listed = run("cargo", ["nextest", "run", ...targets, "--all-features"]);
  // The next worktree needs what was compiled, whatever the tests said.
  if (listed === 0 || listed === TESTS_FAILED)
    keep(["test", "--no-run", ...targets, "--all-features"]);
  const own = Object.entries(OWN_MAIN).flatMap(([kind, names]) =>
    names.flatMap((name) => [`--${kind}`, name]),
  );
  // Also after a failure: one run says all there is to mend.
  const rest = run("cargo", ["test", "--all-features", ...own]);
  return listed === 0 && rest === 0 ? 0 : 1;
}

const path = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === path) {
  const cwd = resolve(dirname(path), "..");
  process.exitCode = testRust({
    nextest: hasNextest,
    suites() {
      for (const written of writeSuites()) console.error(`test-rust: wrote ${written}, commit it`);
      return undeclared();
    },
    run: (command, args) => spawnSync(command, args, { cwd, stdio: "inherit" }).status ?? 1,
    keep: giveBuild,
    print: (line) => console.error(line),
  });
}
