#!/usr/bin/env node
// eval-eris: run the fixed set of errands for Eris (crates/desk-core/tests/errands,
// docs/qa/eris-errands.md) against a real brain and print how she did, print a kept report again,
// or print what changed between two reports. A model run only reports; it is never a merge gate.
//
//   node scripts/eval-eris.mjs <brain>            endue | codex | claude | local[:model] | echo
//   node scripts/eval-eris.mjs summary <report>   the table of one report
//   node scripts/eval-eris.mjs compare <a> <b>    what changed from report a to report b
//
// The run writes its report to DESK_EVAL_REPORT, else target/eval-eris/<brain>-<time>.json.

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const BRAINS = ["endue", "codex", "claude", "local", "echo"];

const ROOT = fileURLToPath(new URL("..", import.meta.url));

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

/** @param {string} file */
const read = (file) => /** @type {Report} */ (JSON.parse(readFileSync(file, "utf8")));

/** Run the set against `name`, then print the report. */
function run(/** @type {string} */ name) {
  const { value } = brainOf(name);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = join(ROOT, "target", "eval-eris");
  const file =
    process.env.DESK_EVAL_REPORT ?? join(dir, `${value.replace(":", "-")}-${stamp}.json`);
  mkdirSync(dir, { recursive: true });
  const args = ["test", "-p", "desk-core", "--test", "errands", "--", "--ignored", "--exact"];
  const ran = spawnSync("cargo", [...args, "real_brain", "--nocapture"], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, DESK_EVAL_BRAIN: value, DESK_EVAL_REPORT: file },
  });
  if (ran.status !== 0) throw new Error(`the run did not finish (exit ${ran.status})`);
  console.log(`\n${summary(read(file))}\n\nreport: ${file}`);
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "summary" && args.length === 1) console.log(summary(read(args[0])));
  else if (command === "compare" && args.length === 2)
    console.log(compare(read(args[0]), read(args[1])));
  else if (command && args.length === 0) run(command);
  else
    throw new Error("usage: eval-eris.mjs <brain> | summary <report> | compare <before> <after>");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main();
  } catch (error) {
    console.error(`eval-eris: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
