#!/usr/bin/env node
// deny: deny.toml's rules on what the Rust workspace depends on (#921, ADR 0452).
//
//   node scripts/deny.mjs bans licenses sources   what needs no network (just check)
//   node scripts/deny.mjs advisories              what does (just deny-advisories)

import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const INSTALL = "cargo install --locked cargo-deny@0.20.2";

/** Whether this machine has cargo-deny. */
export const hasCargoDeny = () => spawnSync("cargo", ["deny", "--version"]).status === 0;

/**
 * The recipe.
 * @param {string[]} checks
 * @param {{
 *   installed: () => boolean,
 *   run: (command: string, args: string[]) => boolean,
 *   print: (line: string) => void,
 * }} host `run` answers whether the command passed
 * @returns {number} the exit code
 */
export function deny(checks, { installed, run, print }) {
  if (!installed()) {
    print("deny: cargo-deny is not here. Add it, then run this again:");
    print(`  ${INSTALL}`);
    return 1;
  }
  // A second version that is gone comes off the skip list, so it cannot come back unseen.
  const gone = ["-D", "unmatched-skip", "-D", "unnecessary-skip"];
  return run("cargo", ["deny", "check", ...gone, ...checks]) ? 0 : 1;
}

const path = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === path) {
  const root = resolve(dirname(path), "..");
  process.exitCode = deny(process.argv.slice(2), {
    installed: hasCargoDeny,
    run: (command, args) => spawnSync(command, args, { cwd: root, stdio: "inherit" }).status === 0,
    print: (line) => console.error(line),
  });
}
