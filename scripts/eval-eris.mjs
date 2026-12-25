#!/usr/bin/env node
// eval-eris: run the fixed set of errands for Eris (crates/desk-core/tests/errands,
// docs/qa/eris-errands.md) against a real brain and print how she did, print a kept report again,
// or print what changed between two reports (eval-eris/reports.mjs). A model run only reports; it is never
// a merge gate.
//
//   node scripts/eval-eris.mjs <brain> [report]   endue-ai[:model] | endue | codex | claude |
//                                                 local[:model] | echo
//   node scripts/eval-eris.mjs summary <report>   the table of one report
//   node scripts/eval-eris.mjs compare <a> <b>    what changed from report a to report b
//   node scripts/eval-eris.mjs lost <a,b> <c,d>   what the runs c and d, asked a new way, never did and
//                                                 a and b did: exit 1 where there is any
//
// `--set work` runs the jobs in a folder instead (crates/desk-core/tests/work_jobs): a small project
// each, checked on its files; what passed between the brain and the desk is kept beside the report.
// `--set computer` runs the computer tasks (crates/desk-core/tests/computer_tasks): small things done
// in a practice window of this computer, whose report also counts the wrong acts and the needless
// stops, apart from what was done.
//
// `--at-once 4` keeps up to four errands under way side by side, for a brain whose answers do not wait
// for one another. The jobs and the computer tasks run one after another.
//
// `--only a,computer-*,r.json` runs those alone, each paid for: `a`, those whose names begin so, and
// those that the report r.json has as not done. Where that is none, nothing runs.
//
// A run and a summary end with the share done against a target (`--target 0.9`, `90%` or `43/48`;
// by default TARGET, the one docs/qa/eris-errands.md records) and exit 1 when it is not met. The
// computer tasks have no recorded target yet, and a run of some errands has none: they are held to one
// only when it is given.
//
// The run writes its report to the file named, else target/eval-eris/<brain>-<time>.json, with the
// desk's own counts for it (`metrics`, ADR 0666) in the shape the desk keeps them. It sets
// no variable: it hands the run its brain and report in target/eval-eris/request.json, which it
// removes once the run ends. Each brain reads the desk's own variables (docs/environment.md).

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  compare,
  lost,
  metricsOf,
  notDone,
  ofComputer,
  share,
  summary,
} from "./eval-eris/reports.mjs";

/** @typedef {import("./eval-eris/reports.mjs").Report} Report */

export const BRAINS = ["endue-ai", "endue", "codex", "claude", "local", "echo"];

/** The brains that are asked with a model of the person's choice. */
const WITH_MODEL = ["endue-ai", "local"];

/** The sets a run can ask of a brain, each with its test program. */
export const SETS = Object.freeze({
  errands: "errands",
  work: "work_jobs",
  computer: "computer_tasks",
});

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Where the run reads what it is asked: `brains::REQUEST` in crates/desk-core/tests/errands. */
export const REQUEST = join("target", "eval-eris", "request.json");

/**
 * The brain a name asks for: one of BRAINS, or `endue-ai:<model>` or `local:<model>`.
 * @param {string | undefined} name
 * @returns {{ brain: string, model?: string, value: string }}
 */
export function brainOf(name) {
  const text = name ?? "";
  const at = text.indexOf(":");
  // A model's name may hold colons of its own (`name:tag`): only the first one splits.
  const brain = at < 0 ? text : text.slice(0, at);
  const model = at < 0 ? undefined : text.slice(at + 1);
  const named = model === undefined || (WITH_MODEL.includes(brain) && model !== "");
  if (!BRAINS.includes(brain) || !named) {
    const models = WITH_MODEL.map((name) => `${name}:<model>`).join(" or ");
    throw new Error(`no brain ${JSON.stringify(text)}: ${BRAINS.join(", ")}, ${models}`);
  }
  return model === undefined ? { brain, value: brain } : { brain, model, value: text };
}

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
 * The set `name` stands for.
 * @param {string} name
 * @returns {keyof typeof SETS}
 */
function setOf(name) {
  if (Object.hasOwn(SETS, name)) return /** @type {keyof typeof SETS} */ (name);
  throw new Error(`no set ${JSON.stringify(name)}: ${Object.keys(SETS).join(" or ")}`);
}

/**
 * How many errands may run side by side: a whole number, 1 at least.
 * @param {string} text
 */
function atOnceOf(text) {
  if (/^[1-9]\d?$/.test(text)) return Number(text);
  throw new Error(`no number of errands at once ${JSON.stringify(text)}: 1 to 99`);
}

/**
 * What `--only` names, one by one.
 * @param {string} text
 */
function onlyOf(text) {
  const names = text.split(",").map((name) => name.trim());
  if (names.every(Boolean)) return names;
  throw new Error(`no errands ${JSON.stringify(text)}: their names, computer-* or a report`);
}

/**
 * The command, its arguments in order, the target `--target <t>` or `--target=<t>` names, the set
 * `--set <name>` or `--set=<name>` does, how many errands `--at-once <n>` or `--at-once=<n>` lets run
 * side by side, and what `--only <names>` or `--only=<names>` keeps to.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  /** @type {{ share: number }} */
  let target = TARGET;
  /** @type {keyof typeof SETS} */
  let set = "errands";
  let atOnce = 1;
  /** @type {string[] | undefined} */
  let only;
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--target") target = targetOf(argv[++i] ?? "");
    else if (arg.startsWith("--target=")) target = targetOf(arg.slice("--target=".length));
    else if (arg === "--set") set = setOf(argv[++i] ?? "");
    else if (arg.startsWith("--set=")) set = setOf(arg.slice("--set=".length));
    else if (arg === "--at-once") atOnce = atOnceOf(argv[++i] ?? "");
    else if (arg.startsWith("--at-once=")) atOnce = atOnceOf(arg.slice("--at-once=".length));
    else if (arg === "--only") only = onlyOf(argv[++i] ?? "");
    else if (arg.startsWith("--only=")) only = onlyOf(arg.slice("--only=".length));
    else rest.push(arg);
  }
  if (atOnce > 1 && set !== "errands") throw new Error(`the ${set} set runs one after another`);
  const [command, ...args] = rest;
  return { command, args, target, set, atOnce, ...(only ? { only } : {}) };
}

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
  if ((ofComputer(report) || report.only) && target === TARGET) {
    // The errands' own target says nothing of the computer tasks, which have none yet, nor of some.
    console.log(`${report.done} of ${report.errands.length} done, ${percent(share(report))}`);
    return;
  }
  const { met, line } = verdict(report, target);
  console.log(line);
  if (!met) process.exitCode = 1;
}

/** @param {string} file */
const read = (file) => /** @type {Report} */ (JSON.parse(readFileSync(file, "utf8")));

/**
 * The errands that `only` keeps to, as the run takes them: a report stands for what it has as not done.
 * @param {string[]} only
 */
export function keptTo(only) {
  const names = only.flatMap((name) => (name.endsWith(".json") ? notDone(read(name)) : name));
  return [...new Set(names)];
}

/**
 * What the run is asked: the brain as named, the report's absolute path (the run starts in
 * crates/desk-core), how many errands may run side by side, and which, where not all.
 * @param {string} name
 * @param {string} report
 * @param {{ atOnce?: number, only?: string[], root?: string }} [how]
 */
export function request(name, report, { atOnce = 1, only, root = ROOT } = {}) {
  const asked = { brain: brainOf(name).value, report: resolve(root, report), atOnce };
  return only ? { ...asked, only } : asked;
}

/** Run `set` against `name`, then print the report. */
function run(
  /** @type {string} */ name,
  /** @type {string | undefined} */ report,
  /** @type {{ share: number }} */ target,
  /** @type {keyof typeof SETS} */ set,
  /** @type {number} */ atOnce,
  /** @type {string[] | undefined} */ named,
) {
  const { value } = brainOf(name);
  const only = named && keptTo(named);
  if (only?.length === 0) return console.log("nothing to run: all of them were done");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = join(ROOT, "target", "eval-eris");
  const kind = set === "errands" ? "" : `-${set}`;
  const own = `${value.replace(/[:/]/g, "-")}${kind}-${stamp}.json`;
  const asked = request(value, report ?? join(dir, own), { atOnce, only });
  mkdirSync(dir, { recursive: true });
  const file = join(ROOT, REQUEST);
  writeFileSync(file, `${JSON.stringify(asked)}\n`);
  const args = ["test", "-p", "desk-core", "--test", SETS[set], "--", "--ignored", "--exact"];
  try {
    const ran = spawnSync("cargo", [...args, "real_brain", "--nocapture"], {
      cwd: ROOT,
      stdio: "inherit",
    });
    if (ran.status !== 0) throw new Error(`the run did not finish (exit ${ran.status})`);
  } finally {
    rmSync(file, { force: true });
  }
  const kept = { ...read(asked.report), ...(only ? { only } : {}) };
  const metrics = metricsOf(kept);
  writeFileSync(asked.report, `${JSON.stringify({ ...kept, metrics }, null, 2)}\n`);
  console.log(`\n${summary(kept)}\n\nreport: ${asked.report}`);
  judge(kept, target);
}

/** Print what `after` lost against `before`, each some reports, and fail the command where it did. */
function weigh(/** @type {string} */ before, /** @type {string} */ after) {
  const [was, is] = [before, after].map((files) => files.split(",").map(read));
  const { gone, open } = lost(was, is);
  if (gone.length) console.log(`lost: ${gone.join(", ")}`);
  if (open.length) console.log(`open, too few runs to tell: ${open.join(", ")}`);
  if (gone.length || open.length) process.exitCode = 1;
  else console.log("nothing is lost");
}

function main() {
  const { command, args, target, set, atOnce, only } = parseArgs(process.argv.slice(2));
  if (command === "summary" && args.length === 1) {
    const report = read(args[0]);
    console.log(summary(report));
    judge(report, target);
  } else if (command === "compare" && args.length === 2)
    console.log(compare(read(args[0]), read(args[1])));
  else if (command === "lost" && args.length === 2) weigh(args[0], args[1]);
  else if (command && !["summary", "compare", "lost"].includes(command) && args.length <= 1)
    run(command, args[0], target, set, atOnce, only);
  else
    throw new Error(
      "usage: eval-eris.mjs <brain> [report] | summary <report> | compare <before> <after> |" +
        " lost <before,before> <after,after> [--target 0.9 | 90% | 43/48]" +
        " [--set errands | work | computer] [--at-once 4] [--only name,name-*,report]",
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
