#!/usr/bin/env node
// check-targets: what `just check` finds on this machine, for the desk's other systems (#924).
//
//   node scripts/check-targets.mjs   (just check-targets)
//
// It lints the workspace's default members, and the shell, for Linux and for Windows. A type check
// links nothing, so the C that build scripts compile is never read: scripts/check-targets/ stands
// for the compiler, the archiver and pkg-config they ask for, and no cross toolchain is needed.
// `cef/dox` keeps the shell's build from downloading the engine.

import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const TARGETS = ["x86_64-unknown-linux-gnu", "x86_64-pc-windows-msvc"];

const path = fileURLToPath(import.meta.url);
const root = resolve(dirname(path), "..");
const standIn = (/** @type {string} */ name) => join(root, "scripts/check-targets", name);

/** What tells a target's build scripts of the stand-ins. @param {string} target */
function environment(target) {
  const of = target.replaceAll("-", "_");
  return {
    [`CC_${of}`]: standIn("cc"),
    [`CXX_${of}`]: standIn("cc"),
    [`AR_${of}`]: standIn("ar"),
    PKG_CONFIG: standIn("pkg-config"),
    PKG_CONFIG_ALLOW_CROSS: "1",
  };
}

/**
 * The recipe.
 * @param {{
 *   installed: () => string[],
 *   run: (command: string, args: string[], env: Record<string, string>) => boolean,
 *   print: (line: string) => void,
 * }} host `installed` are the targets rustup has; `run` answers whether the command passed
 * @returns {number} the exit code
 */
export function checkTargets({ installed, run, print }) {
  const here = installed();
  const missing = TARGETS.filter((target) => !here.includes(target));
  if (missing.length) {
    print("check-targets: Rust's library for a target is not here. Add it, then run this again:");
    print(`  rustup target add ${missing.join(" ")}`);
    return 1;
  }
  const failed = TARGETS.filter((target) => {
    const passed = [["--all-targets"], ["-p", "desk-shell", "--features", "cef/dox"]].map((what) =>
      run(
        "cargo",
        ["clippy", ...what, "--target", target, "--", "-D", "warnings"],
        environment(target),
      ),
    );
    return passed.includes(false);
  });
  for (const target of failed) print(`check-targets: ${target} does not pass`);
  return failed.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === path) {
  process.exitCode = checkTargets({
    installed: () =>
      spawnSync("rustup", ["target", "list", "--installed"], { cwd: root, encoding: "utf8" })
        .stdout.split("\n")
        .filter(Boolean),
    run: (command, args, env) =>
      spawnSync(command, args, { cwd: root, env: { ...process.env, ...env }, stdio: "inherit" })
        .status === 0,
    print: (line) => console.error(line),
  });
}
