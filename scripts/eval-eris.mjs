#!/usr/bin/env node
// eval-eris: run the fixed set of errands for Eris (crates/desk-core/tests/errands,
// docs/qa/eris-errands.md) against a real brain and print how she did, print a kept report again,
// or print what changed between two reports. A model run only reports; it is never a merge gate.
//
//   node scripts/eval-eris.mjs <brain> [report]   endue | codex | claude | local[:model] | echo
//   node scripts/eval-eris.mjs summary <report>   the table of one report
//   node scripts/eval-eris.mjs compare <a> <b>    what changed from report a to report b
//
// The run writes its report to the file named, else target/eval-eris/<brain>-<time>.json, with the
// desk's own counts for it (`metrics`, ADR 0665) in the shape the desk keeps them, and prints the
// measures it can tell against the desk's targets (packages/runtime/src/metrics/targets.json). It sets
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

/** The desk's names and targets (ADR 0665), the file the runtime reads too. */
const TARGETS = join(ROOT, "packages", "runtime", "src", "metrics", "targets.json");

const two = (/** @type {number} */ n) => String(n).padStart(2, "0");

/**
 * The run's counts as the desk keeps its own (`eris-metrics`, ADR 0665): one local day, the day it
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

/**
 * The measures of the desk's targets a run can tell (a share of the counts it writes), a line each.
 * @param {Report} report
 */
export function measures(report) {
  const targets = JSON.parse(readFileSync(TARGETS, "utf8"));
  const counts = Object.values(metricsOf(report).days)[0]?.counts ?? {};
  const told = new Set(["request.done", "request.failed", "request.stopped"]);
  const sum = (/** @type {string[]} */ names) => names.reduce((a, n) => a + (counts[n] ?? 0), 0);
  return targets.measures
    .filter(
      (/** @type {any} */ m) =>
        m.kind === "share" && [...m.of, ...m.over].every((/** @type {string} */ n) => told.has(n)),
    )
    .map((/** @type {any} */ m) => {
      const over = sum(m.over);
      const value = over > 0 ? sum(m.of) / over : undefined;
      const target =
        m.least !== undefined ? `at least ${m.least * 100}%` : `at most ${m.most * 100}%`;
      const met =
        value === undefined
          ? "none"
          : (m.least !== undefined && value < m.least) || (m.most !== undefined && value > m.most)
            ? "missed"
            : "met";
      const shown = value === undefined ? "none" : `${Math.round(value * 100)}%`;
      return `${m.id}: ${shown} (target: ${target}): ${met}`;
    })
    .join("\n");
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
function run(/** @type {string} */ name, /** @type {string | undefined} */ report) {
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
  console.log(`\n${summary(kept)}\n\n${measures(kept)}\n\nreport: ${asked.report}`);
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "summary" && args.length === 1) {
    const kept = read(args[0]);
    console.log(`${summary(kept)}\n\n${measures(kept)}`);
  } else if (command === "compare" && args.length === 2)
    console.log(compare(read(args[0]), read(args[1])));
  else if (command && command !== "summary" && command !== "compare" && args.length <= 1)
    run(command, args[0]);
  else
    throw new Error(
      "usage: eval-eris.mjs <brain> [report] | summary <report> | compare <before> <after>",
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
