#!/usr/bin/env node
// release-profile: what each way to optimize a release costs and gives (#919, ADR 0451).
//
//   CEF_PATH=~/.cache/desk/cef node scripts/release-profile.mjs [--only thin,fat] [--startup thin]
//
// For each candidate it makes a clean release build as `just package-shell` does, in a target folder
// of its own that goes afterwards, and measures the build, its sizes, the compose bench and the
// shell's drag step. `--startup` names the candidates whose start-up is measured too: it puts the
// desk's window on the screen. Run it on a quiet Mac. What it measured is in
// target/release-profile/results.json after each candidate, and a run goes on from there: remove the
// file to start over.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { cpus, loadavg, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { plan, readPin } from "./cef-fetch.mjs";

/** The shell's budget of a title-bar drag (desktop/desk/shell/src/compositor_window/draw_cost_tests.rs). */
const DRAG_STEP = "a_drag_step_of_a_thirteen_window_desk_fits_in_half_a_frame";
/** What the compose bench writes in `DESK_PERF_OUT`, and the start-up spec in e2e/test-results/perf. */
const COMPOSE = "compose.measured.json";
const STARTUP = "startup.measured.json";
/** How often the bench and the drag step run; the table has the medians. */
const RUNS = 3;
/** The measurements after a build wait for the load average to fall to this, or this long. */
const QUIET = { load: 6, ms: 5 * 60_000 };

const profile = (lto, units, strip = "debuginfo") => ({
  CARGO_PROFILE_RELEASE_LTO: lto,
  CARGO_PROFILE_RELEASE_CODEGEN_UNITS: units,
  CARGO_PROFILE_RELEASE_STRIP: strip,
});
/** The profiles to choose from. `debuginfo` is what Cargo strips when nothing says otherwise. */
export const CANDIDATES = {
  defaults: profile("false", "16"),
  "defaults-stripped": profile("false", "16", "symbols"),
  thin: profile("thin", "16"),
  "thin-stripped": profile("thin", "16", "symbols"),
  fat: profile("fat", "1"),
  "fat-stripped": profile("fat", "1", "symbols"),
};

const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

/**
 * A candidate's row of the table.
 * @param {string} name
 * @param {Record<string, any>} [result] what was measured of it, and what failed
 */
export function rowOf(name, result) {
  if (!result) return `| ${name} | not measured |`;
  if (result.failed) return `| ${name} | failed: ${result.failed} |`;
  const { load, compose, dragMs, startup } = result;
  const of = (key, digits = 3) => median(compose.map((run) => run[key])).toFixed(digits);
  let start = "-";
  if (startup?.failed) start = `failed: ${startup.failed}`;
  else if (startup) start = [startup.readyMs, startup.firstFrameMs].map(Math.round).join(", ");
  const loads = [load.build, load.bench, startup?.load].filter((at) => at !== undefined);
  const cells = [
    name,
    (result.shellBytes / 1e6).toFixed(1),
    (result.cliBytes / 1e6).toFixed(1),
    (result.shellSeconds + result.cliSeconds).toFixed(0),
    of("frameMs"),
    of("cpuMs"),
    of("startMs", 1),
    median(dragMs).toFixed(3),
    start,
    loads.map((at) => at.toFixed(1)).join(", "),
  ];
  return `| ${cells.join(" | ")} |`;
}

/**
 * The table, with a row for each candidate.
 * @param {Record<string, Record<string, any>>} results
 * @param {string} machine
 */
export function tableOf(results, machine) {
  const days = new Set(Object.values(results).map(({ date }) => date));
  return [
    `${[machine, ...[...days].filter(Boolean).sort()].join(", ")}.`,
    "",
    "| Candidate | `endue-desk` (MB) | `endue` (MB) | Clean build (s) | Compose, p95 (ms) | Its CPU, p95 (ms) | Compositor's start (ms) | Drag step, p95 (ms) | Start-up: ready, first frame (ms) | Load average: build, bench, start-up |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...Object.keys(CANDIDATES).map((name) => rowOf(name, results[name])),
  ].join("\n");
}

/**
 * @param {string[]} argv
 * @param {{
 *   root: string,
 *   env: Record<string, string | undefined>,
 *   machine: string,
 *   exists: (path: string) => boolean,
 *   read: (path: string) => string | undefined,
 *   write: (path: string, text: string) => void,
 *   remove: (path: string) => void,
 *   size: (path: string) => number,
 *   now: () => Date,
 *   load: () => number,
 *   rest: () => Promise<void>,
 *   run: (command: string, args: string[], env?: object) => { status: number | null, stdout: string, stderr: string },
 *   say: (line: string) => void,
 *   print: (text: string) => void,
 * }} host `run` runs in the root with this environment, or the process's own; `rest` waits for the
 *   machine to be quiet
 * @returns {Promise<number>} the exit code
 */
export async function releaseProfile(argv, host) {
  const { root, env, read, write, remove, load, run, say } = host;
  const { only, startup } = parseArgs({
    args: argv,
    options: { only: { type: "string" }, startup: { type: "string" } },
  }).values;
  const all = Object.keys(CANDIDATES);
  const names = only?.split(",") ?? all;
  const starting = startup?.split(",") ?? [];
  const unknown = [...names, ...starting].find((name) => !all.includes(name));
  if (unknown !== undefined) {
    say(`no candidate is called "${unknown}": they are ${all.join(", ")}`);
    return 2;
  }
  // Without it, cef-dll-sys downloads CEF in the middle of a build that is timed.
  const triple = `${process.arch === "x64" ? "x86_64" : "aarch64"}-apple-darwin`;
  if (!env.CEF_PATH || !host.exists(plan(readPin(), triple, env.CEF_PATH).dir)) {
    say("CEF_PATH names no folder with the pinned CEF (node scripts/cef-fetch.mjs makes it)");
    return 2;
  }

  const file = join(root, "target/release-profile/results.json");
  const results = JSON.parse(read(file) ?? "{}");
  /** Run a step, or throw its name. */
  const step = (what, command, args, env) => {
    say(what);
    const { status, stdout, stderr } = run(command, args, env);
    if (status === 0) return stdout;
    say(`${what} failed\n${stdout}${stderr}`);
    throw new Error(what.replace(/^[^:]+: /u, ""));
  };

  const measures = (name) => !results[name] || results[name].failed;
  const starts = (name) =>
    starting.includes(name) && (!results[name]?.startup || results[name].startup.failed);
  const left = all
    .filter((name) => names.includes(name) || starting.includes(name))
    .filter((name) => measures(name) || starts(name));
  if (left.length > 0) {
    // What `just package-shell` makes first: the shell holds these pages.
    step("the pages", "just", ["build-sdk", "build-ui"]);
    step("the desk's page", "pnpm", ["--filter", "@endue-ai/desk-app", "build"]);
  }
  for (const name of left) {
    let result = results[name];
    const target = join(root, "target/release-profile", name);
    const builder = { name, target, root, env: buildEnv(name, target, host), step, host };
    remove(target);
    if (measures(name)) {
      result = { date: host.now().toISOString().slice(0, 10), load: { build: load() } };
      try {
        await measured(result, builder);
      } catch (error) {
        result.failed = error.message;
      }
    }
    if (starts(name) && !result.failed) {
      try {
        result.startup = await started(builder);
      } catch (error) {
        result.startup = { failed: error.message };
      }
    }
    remove(target);
    results[name] = result;
    write(file, `${JSON.stringify(results, null, 2)}\n`);
  }
  host.print(tableOf(results, host.machine));
  return Object.values(results).some(({ failed, startup }) => failed || startup?.failed) ? 1 : 0;
}

/** What cargo builds a package with, and a candidate's profile. */
function buildEnv(name, target, { run, env }) {
  const { stdout } = run(
    "bash",
    ["-euc", 'source scripts/package-build-env.sh; exec node -p "JSON.stringify(process.env)"'],
    { ...env, CARGO_TARGET_DIR: target, DESK_VERSION: "0.0.0" },
  );
  return { ...JSON.parse(stdout), CARGO_TARGET_DIR: target, ...CANDIDATES[name] };
}

/** Put in `result` the time of a clean build and its sizes, then the bench and the drag step. */
async function measured(result, { name, target, env, step, host }) {
  const cargo = (what, args, more = {}) =>
    step(`${name}: ${what}`, "cargo", args, { ...env, ...more });
  const seconds = (work) => {
    const from = host.now().getTime();
    work();
    return (host.now().getTime() - from) / 1000;
  };
  const build = ["build", "-q", "--bins", "--release", "-p"];
  result.shellSeconds = seconds(() => cargo("the shell's build", [...build, "desk-shell"]));
  result.cliSeconds = seconds(() => cargo("the CLI's build", [...build, "desk-cli"]));
  result.shellBytes = host.size(join(target, "release/endue-desk"));
  result.cliBytes = host.size(join(target, "release/endue"));

  const bench = ["bench", "-q", "-p", "desk-compositor", "--bench", "compose"];
  const drag = ["test", "-q", "-p", "desk-shell", "--lib", "--release"];
  cargo("the compose bench's build", [...bench, "--no-run"]);
  cargo("the drag step's build", [...drag, "--no-run"]);
  await host.rest();
  result.load.bench = host.load();
  result.compose = [];
  result.dragMs = [];
  for (let run = 1; run <= RUNS; run++) {
    cargo(`the compose bench, run ${run}`, bench, { DESK_PERF_OUT: target });
    const { compose, composeStartup } = JSON.parse(host.read(join(target, COMPOSE)));
    result.compose.push({
      frameMs: compose.p95Ms,
      cpuMs: compose.composeCpuP95Ms,
      startMs: composeStartup.firstComposeMs,
    });
    const said = cargo(`the drag step, run ${run}`, [...drag, DRAG_STEP, "--", "--nocapture"]);
    result.dragMs.push(JSON.parse(/drag-step-cost (\{.*\})/u.exec(said)[1]).p95Ms);
  }
}

/** The start-up spec on a bundle of the candidate, with the debug assertions `just perf-motion` adds. */
async function started({ name, target, root, env, step, host }) {
  // A release's shell opens no port for the spec to drive it by and takes no folder of apps from it.
  const { DESK_PACKAGED_SHELL: _, ...development } = env;
  const assertions = ["desk-shell", "desk-boot"].flatMap((crate) => [
    "--config",
    `profile.release.package.${crate}.debug-assertions=true`,
  ]);
  const build = ["build", "-q", "-p", "desk-shell", "--bins", "--release", ...assertions];
  step(`${name}: the shell's build with debug assertions`, "cargo", build, development);
  // The program that makes the bundle is built in the usual target folder, once.
  const bundle = join(target, "bundle");
  const bundler = ["run", "-q", "-p", "desk-shell", "--target-dir", join(root, "target")];
  step(
    `${name}: the bundle`,
    "cargo",
    [...bundler, "--features", "bundle", "--bin", "desk-shell-bundle", "--", bundle, "release"],
    { ...host.env, CARGO_TARGET_DIR: target },
  );
  await host.rest();
  const at = host.load();
  const file = join(root, "e2e/test-results/perf", STARTUP);
  host.remove(file);
  host.say(`${name}: the start-up spec`);
  // It also fails a start-up slower than the baseline, which is a number like any other here.
  const { stdout, stderr } = host.run(
    "pnpm",
    ["exec", "wdio", "run", "e2e/perf/wdio.conf.ts", "--spec", "e2e/perf/startup.perf.ts"],
    { ...host.env, DESK_APP: join(bundle, "endue.app/Contents/MacOS/endue-desk") },
  );
  const text = host.read(file);
  if (text === undefined) {
    host.say(`the start-up spec measured nothing\n${stdout}${stderr}`);
    throw new Error("the start-up spec");
  }
  const { readyMs, firstFrameMs } = JSON.parse(text).startup;
  return { load: at, readyMs, firstFrameMs };
}

const path = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === path) {
  const root = resolve(dirname(path), "..");
  const run = (command, args, env = process.env) => {
    const { status, stdout, stderr } = spawnSync(command, args, {
      cwd: root,
      env,
      encoding: "utf8",
      maxBuffer: 2 ** 30,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status, stdout: stdout ?? "", stderr: stderr ?? "" };
  };
  const ask = (command, args) => run(command, args).stdout.trim();
  const load = () => loadavg()[0];
  process.exitCode = await releaseProfile(process.argv.slice(2), {
    root,
    env: process.env,
    machine: [
      `${ask("sysctl", ["-n", "hw.model"])} (${cpus()[0].model})`,
      `${cpus().length} cores`,
      `${totalmem() / 2 ** 30} GB`,
      `macOS ${ask("sw_vers", ["-productVersion"])}`,
    ].join(", "),
    exists: existsSync,
    read: (file) => (existsSync(file) ? readFileSync(file, "utf8") : undefined),
    write(file, text) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    },
    remove: (at) => rmSync(at, { recursive: true, force: true }),
    size: (file) => statSync(file).size,
    now: () => new Date(),
    load,
    async rest() {
      const until = Date.now() + QUIET.ms;
      while (load() > QUIET.load && Date.now() < until) await delay(5_000);
    },
    run,
    say: (line) => console.error(`release-profile: ${line}`),
    print: (text) => console.log(text),
  });
}
