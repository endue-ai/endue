#!/usr/bin/env node
// e2e: the one way to run the runtime's Playwright tests (ADR 0018, ADR 0144).
//
//   node scripts/e2e.mjs test [playwright args]    (just test-e2e)      the runtime e2e
//   node scripts/e2e.mjs perf [check|record]       (just perf-opening)  the opening frame time
//
// Every OS runs Playwright's headless Chromium natively, four workers a run, eight on a large computer
// that is not busy (ADR 0938), one for perf.
// Outside CI the run holds a lease the Playwright configs' guard checks, so on macOS a Playwright that
// skipped this runner refuses to start; an AI agent never asks for a headed, UI or debug run there,
// since those open Chromium windows on WindowServer (scripts/e2e/plan.mjs).

import { spawn } from "node:child_process";
import { availableParallelism, loadavg } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deskWmWasm, stale } from "./desk-wm-wasm.mjs";
import { checkSession, report } from "./doctor.mjs";
import { leaseRoot, openLease, runsNow } from "./e2e/lease.mjs";
import { planRun, Refusal } from "./e2e/plan.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SIGNALS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };

let child = null;
let lease = null;

function release() {
  lease?.release();
  lease = null;
}

for (const [signal, code] of Object.entries(SIGNALS)) {
  process.on(signal, () => {
    child?.kill(signal);
    release();
    process.exit(code);
  });
}
process.on("exit", release);

function run(command, args, options = {}) {
  return new Promise((done, fail) => {
    child = spawn(command, args, {
      stdio: "inherit",
      shell: process.platform === "win32",
      ...options,
    });
    child.on("error", fail);
    child.on("exit", (code, signal) => {
      child = null;
      done(code ?? SIGNALS[signal] ?? 1);
    });
  });
}

function playwright(plan) {
  const env = { ...process.env, ...plan.env };
  if (lease) {
    env.DESK_E2E_RUN = lease.file;
    env.DESK_E2E_TOKEN = lease.token;
  }
  if (plan.workers) env.DESK_E2E_WORKERS = String(plan.workers);
  const args = [
    "--filter",
    "@endue-ai/runtime",
    "exec",
    "playwright",
    "test",
    "--config",
    plan.config,
  ];
  return run("pnpm", [...args, ...plan.args], { env, cwd: REPO });
}

/** How much room this computer has for a run. `just verify` says how busy it was before its own work. */
const computer = () => ({
  cores: availableParallelism(),
  load: process.platform === "win32" ? null : Number(process.env.DESK_E2E_LOAD ?? loadavg()[0]),
  runs: runsNow(leaseRoot()),
});

async function main([command, ...args]) {
  let plan;
  try {
    const { platform, env } = process;
    plan = planRun({ command, args, platform, env, computer: env.CI ? undefined : computer() });
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    console.error(`e2e: ${error.message}`);
    return 2;
  }
  if (process.platform === "darwin" && !process.env.CI) {
    const session = await checkSession();
    if (!session.ok) {
      console.error(report(session));
      return 3;
    }
  }
  // The fixture server serves the window manager as WebAssembly. In a fresh checkout that is compiled
  // first, which takes minutes on a busy machine, and Playwright gives its server one to answer.
  if (stale()) console.error("e2e: compiling the window manager to WebAssembly");
  deskWmWasm();
  if (!process.env.CI) {
    lease = openLease({ root: leaseRoot(), owner: { pid: process.pid, cwd: REPO, command } });
  }
  try {
    return await playwright(plan);
  } finally {
    release();
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(`e2e: ${error.message}`);
  process.exitCode = 1;
}
