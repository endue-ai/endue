#!/usr/bin/env node
// verify: what a change needs checked, everything side by side (`just verify`).
//
//   node scripts/verify.mjs            the branch against origin/main, with what is not committed yet
//   node scripts/verify.mjs --all      as if every file had changed
//   node scripts/verify.mjs --plan     say what would run, and run nothing
//
// `just check`, `just test` and `just check-shell` run the same commands one after another. Here a
// command waits only for cargo's one build folder, and one that reads nothing the change touched is
// left out (verify/plan.mjs). Each command's output is in target/verify/; a failed one's end is shown.

import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync } from "node:fs";
import { loadavg } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { plan } from "./verify/plan.mjs";
import { recipe, runAll, tracks } from "./verify/tracks.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LOGS = join(root, "target/verify");
/** Cargo's word that a build is done: from here on another command may build. */
const BUILT = /^\s*Finished `/m;
/** How many lines of a failed command's output are shown. */
const SHOWN = 80;
const OPTIONS = ["--all", "--plan"];

const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 }).split("\0");

/** What the branch, and the files that are not committed yet, change against origin/main. */
function changed() {
  const base = execFileSync("git", ["merge-base", "origin/main", "HEAD"], { cwd: root });
  const files = [
    ...git("diff", "-z", "--name-only", "--no-renames", String(base).trim()),
    ...git("ls-files", "-z", "--others", "--exclude-standard"),
  ];
  return files.filter(Boolean);
}

const logOf = (name) => join(LOGS, `${name.match(/\w[\w.-]*/g)?.join("-")}.log`);
const time = (from) => {
  const seconds = (performance.now() - from) / 1000;
  return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
};

/** The runtime e2e takes its workers by how busy the computer is, and that is not with our own work. */
const env = { ...process.env, DESK_E2E_LOAD: String(loadavg()[0]) };
const running = new Set();

/** Run `line` with its output in a file of its own; its exit code. `built` hears of cargo's word. */
function start({ name, line }, built) {
  const file = logOf(name);
  const out = openSync(file, "w");
  // A group of its own, so that an end reaches what it started too.
  const child = spawn("bash", ["-euo", "pipefail", "-c", line], {
    cwd: root,
    env,
    detached: true,
    stdio: ["ignore", out, out],
  });
  closeSync(out);
  running.add(child);
  const looking = setInterval(() => {
    if (!BUILT.test(readFileSync(file, "utf8"))) return;
    clearInterval(looking);
    built();
  }, 500);
  return new Promise((done) => {
    child.once("exit", (code) => {
      clearInterval(looking);
      running.delete(child);
      done(code ?? 1);
    });
  });
}

/** End what runs when this command is ended. */
function endWithUs() {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
    process.on(signal, () => {
      for (const { pid } of running)
        try {
          process.kill(-pid, "SIGTERM");
        } catch {
          // It ended by itself just now.
        }
      process.exit(1);
    });
}

async function main(args) {
  const unknown = args.filter((arg) => !OPTIONS.includes(arg));
  if (unknown.length > 0) {
    console.error(`verify: ${unknown.join(" ")} is none of its options (${OPTIONS.join(", ")})`);
    process.exitCode = 2;
    return;
  }
  const files = args.includes("--all") ? git("ls-files", "-z").filter(Boolean) : changed();
  const holds = (file) =>
    existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : "";
  const needs = plan(files, holds);
  const recipes = { check: recipe("check", root), shell: recipe("check-shell", root) };
  const todo = tracks(recipes, needs);
  console.log(`verify: ${files.length} files changed`);
  if (args.includes("--plan")) {
    for (const track of todo) console.log(`  ${track.map(({ line }) => line).join("\n    then ")}`);
  } else {
    rmSync(LOGS, { recursive: true, force: true });
    mkdirSync(LOGS, { recursive: true });
    endWithUs();
    const from = performance.now();
    const failed = [];
    await runAll(todo, async (command, built) => {
      const began = performance.now();
      const code = await start(command, built);
      console.log(
        `${code === 0 ? "ok    " : "FAILED"} ${time(began).padStart(6)}  ${command.name}`,
      );
      if (code !== 0) failed.push(command.name);
    });
    for (const name of failed) {
      const lines = readFileSync(logOf(name), "utf8").trimEnd().split("\n");
      const kept = relative(root, logOf(name));
      console.log(`\n== ${name}, the end of ${kept}\n${lines.slice(-SHOWN).join("\n")}`);
    }
    const said = failed.length > 0 ? `failed: ${failed.join(", ")}` : "all passed";
    console.log(`\nverify: ${said}, ${time(from)}`);
    process.exitCode = failed.length > 0 ? 1 : 0;
  }
  for (const line of needs.byHand) console.log(`by hand, for this change: ${line}`);
}

await main(process.argv.slice(2));
