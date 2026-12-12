#!/usr/bin/env node
// eval-eris: run the fixed set of errands for Eris (crates/desk-core/tests/errands,
// docs/qa/eris-errands.md) against a real brain and print how she did, print a kept report again,
// or print what changed between two reports. A model run only reports; it is never a merge gate.
//
//   node scripts/eval-eris.mjs <brain> [report]   endue | codex | claude | local[:model] | echo
//   node scripts/eval-eris.mjs summary <report>   the table of one report
//   node scripts/eval-eris.mjs compare <a> <b>    what changed from report a to report b
//
// A run and a summary end with the share done against a target (`--target 0.9`, `90%` or `43/48`;
// by default TARGET, the one docs/qa/eris-errands.md records) and exit 1 when it is not met.
//
// The run writes its report to the file named, else target/eval-eris/<brain>-<time>.json, with the
// desk's own counts for it (`metrics`, ADR 0666) in the shape the desk keeps them. It sets
// no variable: it hands the run its brain and report in target/eval-eris/request.json, which it
// removes once the run ends. Each brain reads the desk's own variables (docs/environment.md).

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const BRAINS = ["endue", "codex", "claude", "local", "echo"];

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Where the run reads what it is asked: `brains::REQUEST` in crates/desk-core/tests/errands. */
export const REQUEST = join("target", "eval-eris", "request.json");

/**
 * The brain a name asks for: one of BRAINS, or `local:<model>`.
 * @param {string | undefined} name
 * @returns {{ brain: string, model?: string, value: string }}
 */
export function brainOf(name) {
  const text = name ?? "";
  const at = text.indexOf(":");
  // A model's name may hold colons of its own (`name:tag`): only the first one splits.
  const brain = at < 0 ? text : text.slice(0, at);
  const model = at < 0 ? undefined : text.slice(at + 1);
  if (!BRAINS.includes(brain) || (model !== undefined && (brain !== "local" || model === ""))) {
    throw new Error(`no brain ${JSON.stringify(text)}: ${BRAINS.join(", ")} or local:<model>`);
  }
  return model === undefined ? { brain, value: brain } : { brain, model, value: text };
}

/**
 * @typedef {{ id: string, status: "done" | "failed" | "stopped", calls: number, ms: number,
 *   failed?: unknown[], reason?: string }} Outcome
 * @typedef {{ brain: string, model?: string, startedAt: string, errands: Outcome[],
 *   done: number, failed: number, stopped: number }} Report
 */

/**
 * The share of errands done a run is held to: the first report's, 28 of 34 on 2026-12-09
 * (docs/qa/eris-errands.md, "Target").
 */
export const TARGET = Object.freeze({ done: 28, of: 34, share: 28 / 34 });

/**
 * A target as written: a share (`0.9`), a percentage (`90%`) or done of a number (`43/48`).
 * @param {string} text
 * @returns {{ share: number }}
 */
export function targetOf(text) {
  const fail = () => new Error(`no target ${JSON.stringify(text)}: 0.9, 90% or 43/48`);
  const number = (/** @type {string} */ t) => (/^\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN);
  const [top, bottom] = text.split("/");
  const value =
    bottom !== undefined
      ? number(top) / number(bottom)
      : text.endsWith("%")
        ? number(text.slice(0, -1)) / 100
        : number(text);
  if (!(value >= 0 && value <= 1)) throw fail();
  return { share: value };
}

/**
 * The command, its arguments in order, and the target `--target <t>` or `--target=<t>` names.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  /** @type {{ share: number }} */
  let target = TARGET;
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--target") target = targetOf(argv[++i] ?? "");
    else if (arg.startsWith("--target=")) target = targetOf(arg.slice("--target=".length));
    else rest.push(arg);
  }
  const [command, ...args] = rest;
  return { command, args, target };
}

/** @param {Report} report the share of its errands done, 0 for none */
export const share = (report) => (report.errands.length ? report.done / report.errands.length : 0);

const percent = (/** @type {number} */ value) => `${Math.round(value * 100)}%`;

/**
 * Whether a report meets a target, and the line that says so.
 * @param {Report} report
 * @param {{ share: number }} target
 */
export function verdict(report, target) {
  const done = share(report);
  const met = report.errands.length > 0 && done >= target.share;
  const head = `${report.done} of ${report.errands.length} done, ${percent(done)}`;
  const line = met
    ? `${head}: the target of ${percent(target.share)} met`
    : `${head}: under the target of ${percent(target.share)}, not met`;
  return { met, line };
}

/** Print the verdict and fail the command when the target is not met. */
function judge(/** @type {Report} */ report, /** @type {{ share: number }} */ target) {
  const { met, line } = verdict(report, target);
  console.log(line);
  if (!met) process.exitCode = 1;
}

const seconds = (/** @type {number} */ ms) => (ms / 1000).toFixed(1);

/**
 * One report as a table: an errand a line, then the counts.
 * @param {Report} report
 */
export function summary(report) {
  const name = report.model ? `${report.brain} (${report.model})` : report.brain;
  const lines = [
    `${name}, started ${report.startedAt}`,
    "",
    "| errand | status | calls | seconds | why |",
    "| --- | --- | --- | --- | --- |",
    ...report.errands.map(
      (e) => `| ${e.id} | ${e.status} | ${e.calls} | ${seconds(e.ms)} | ${e.reason ?? ""} |`,
    ),
    "",
    `${report.done} done, ${report.failed} failed, ${report.stopped} stopped of ${report.errands.length}`,
  ];
  return lines.join("\n");
}

/**
 * What changed from `before` to `after`: each errand whose status changed, and the counts.
 * @param {Report} before
 * @param {Report} after
 */
export function compare(before, after) {
  const was = new Map(before.errands.map((e) => [e.id, e]));
  const is = new Map(after.errands.map((e) => [e.id, e]));
  const ids = [...new Set([...was.keys(), ...is.keys()])].sort();
  const changed = ids.flatMap((id) => {
    const from = was.get(id)?.status ?? "absent";
    const to = is.get(id)?.status ?? "absent";
    return from === to ? [] : [`${id}: ${from} -> ${to}`];
  });
  const count = (/** @type {keyof Report} */ key) => `${key} ${before[key]} -> ${after[key]}`;
  const calls = (/** @type {Report} */ r) => r.errands.reduce((sum, e) => sum + e.calls, 0);
  return [
    `${before.brain} ${before.startedAt} -> ${after.brain} ${after.startedAt}`,
    ...(changed.length ? changed : ["no errand changed"]),
    `${count("done")}, ${count("failed")}, ${count("stopped")}, calls ${calls(before)} -> ${calls(after)}`,
  ].join("\n");
}

const two = (/** @type {number} */ n) => String(n).padStart(2, "0");

/**
 * The run's counts as the desk keeps its own (`eris-metrics`, ADR 0666): one local day, the day it
 * started, with each errand's end as a request's; a count of none is left out.
 * @param {Report} report
 */
export function metricsOf(report) {
  const at = new Date(report.startedAt);
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  /** @type {Record<string, number>} */
  const counts = {};
  for (const status of /** @type {const} */ (["done", "failed", "stopped"]))
    if (report[status] > 0) counts[`request.${status}`] = report[status];
  return { version: 1, days: { [day]: { counts, ms: {} } } };
}

/** @param {string} file */
const read = (file) => /** @type {Report} */ (JSON.parse(readFileSync(file, "utf8")));

/**
 * What the run is asked: the brain as named, and the report's absolute path (the run starts in
 * crates/desk-core).
 * @param {string} name
 * @param {string} report
 * @param {string} [root]
 */
export function request(name, report, root = ROOT) {
  return { brain: brainOf(name).value, report: resolve(root, report) };
}

/** Run the set against `name`, then print the report. */
function run(
  /** @type {string} */ name,
  /** @type {string | undefined} */ report,
  /** @type {{ share: number }} */ target,
) {
  const { value } = brainOf(name);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = join(ROOT, "target", "eval-eris");
  const asked = request(value, report ?? join(dir, `${value.replace(":", "-")}-${stamp}.json`));
  mkdirSync(dir, { recursive: true });
  const file = join(ROOT, REQUEST);
  writeFileSync(file, `${JSON.stringify(asked)}\n`);
  const args = ["test", "-p", "desk-core", "--test", "errands", "--", "--ignored", "--exact"];
  try {
    const ran = spawnSync("cargo", [...args, "real_brain", "--nocapture"], {
      cwd: ROOT,
      stdio: "inherit",
    });
    if (ran.status !== 0) throw new Error(`the run did not finish (exit ${ran.status})`);
  } finally {
    rmSync(file, { force: true });
  }
  const kept = read(asked.report);
  writeFileSync(
    asked.report,
    `${JSON.stringify({ ...kept, metrics: metricsOf(kept) }, null, 2)}\n`,
  );
  console.log(`\n${summary(kept)}\n\nreport: ${asked.report}`);
  judge(kept, target);
}

function main() {
  const { command, args, target } = parseArgs(process.argv.slice(2));
  if (command === "summary" && args.length === 1) {
    const report = read(args[0]);
    console.log(summary(report));
    judge(report, target);
  } else if (command === "compare" && args.length === 2)
    console.log(compare(read(args[0]), read(args[1])));
  else if (command && command !== "summary" && command !== "compare" && args.length <= 1)
    run(command, args[0], target);
  else
    throw new Error(
      "usage: eval-eris.mjs <brain> [report] | summary <report> | compare <before> <after>" +
        " [--target 0.9 | 90% | 43/48]",
    );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main();
  } catch (error) {
    console.error(`eval-eris: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
