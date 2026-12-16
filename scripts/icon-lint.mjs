#!/usr/bin/env node
// icon-lint: one icon set (docs/design-system.md, "Text and icons", LK-02, LK-04). An icon on a page
// is `<desk-icon name="…">` from @endue-ai/ui's set, at 12, 14, 16 or 20; a page that draws an icon of
// its own (an inline <svg>, one a script makes) draws it on another grid and stroke. This counts, in
// each app's pages and scripts, the shell's and the examples', every SVG a page or a script makes. A
// file's own drawing (a chart, a diagram, a logo as supplied, a document's picture) carries an
// `icon: own` comment on its line or the line before, or in the file's first comment for the whole
// file.
//
//   node scripts/icon-lint.mjs            check every target against its baseline (just check)
//   node scripts/icon-lint.mjs --update   write the baselines as the code stands
//   node scripts/icon-lint.mjs --list     print every finding
//
// Ratchet, as ui-lint's: scripts/icon-lint-baseline/<target>.json holds how many a target may still
// have; a target with no baseline must have none.
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, targets } from "./ui-lint.mjs";

export const BASELINES = join(ROOT, "scripts/icon-lint-baseline");
const OWN = /icon:\s*own/;
const SKIP_DIRS = new Set(["vendor", "node_modules", "dist", "tests", "e2e", "lib", "test-dom"]);
/** An <svg> a page or a string writes, one a script makes with the DOM or a helper. */
const MADE = [
  /<svg\b/g,
  /createElementNS\(\s*[^,()]+,\s*(["'`])svg\1/g,
  /\b(?:h|el|element|make|node|svg|tag)\(\s*(["'`])svg\1/g,
];

/** Whether a file's first comment marks the whole file as its own drawing. */
function ownFile(source) {
  const head = /^\s*(?:<!--([\s\S]*?)-->|\/\*([\s\S]*?)\*\/|((?:\s*\/\/[^\n]*\n)+))/.exec(source);
  return head !== null && OWN.test(head[0]);
}

/** Findings in one page or script: { line, rule: "icon", text }. */
export function lintSource(source) {
  if (ownFile(source)) return [];
  const lines = source.split("\n");
  const marked = (line) => OWN.test(lines[line - 1] ?? "") || OWN.test(lines[line - 2] ?? "");
  const findings = [];
  const seen = new Set();
  for (const pattern of MADE) {
    for (const match of source.matchAll(pattern)) {
      const line = source.slice(0, match.index).split("\n").length;
      const key = `${line}:${match.index}`;
      if (seen.has(key) || marked(line)) continue;
      seen.add(key);
      findings.push({ line, rule: "icon", text: (lines[line - 1] ?? "").trim().slice(0, 80) });
    }
  }
  return findings.sort((a, b) => a.line - b.line);
}

function files(root, dir) {
  const out = [];
  const walk = (abs) => {
    for (const name of readdirSync(abs).sort()) {
      const path = join(abs, name);
      if (statSync(path).isDirectory()) {
        if (!SKIP_DIRS.has(name)) walk(path);
      } else if (/\.(html|js|ts)$/.test(name) && !/\.(test|spec)\.[jt]s$|\.d\.ts$/.test(name)) {
        out.push(path);
      }
    }
  };
  if (existsSync(join(root, dir))) walk(join(root, dir));
  return out;
}

/** Every finding of one target, as { file, line, rule, text }. */
export function lintTarget(target, root = ROOT) {
  return target.dirs
    .flatMap((dir) => files(root, dir))
    .flatMap((path) =>
      lintSource(readFileSync(path, "utf8")).map((f) => ({
        file: relative(root, path).split(sep).join("/"),
        ...f,
      })),
    );
}

/** The targets: every app page, the shell and the examples. @endue-ai/ui holds the set itself. */
export const lintedTargets = (root = ROOT) => targets(root).filter((t) => t.name !== "_ui");

const baselinePath = (name, dir) => join(dir, `${name}.json`);
export function readBaseline(name, dir = BASELINES) {
  const path = baselinePath(name, dir);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")).icon ?? 0) : 0;
}

/** More icons than the baseline allows fail; fewer only ask for a lower baseline. */
export function compare(name, have, allowed) {
  if (have > allowed)
    return { problem: `${name}: ${have} icon(s) outside the set, baseline allows ${allowed}` };
  if (have < allowed) return { note: `${name}: ${have} icon(s), below the baseline's ${allowed}` };
  return {};
}

export function run(argv = process.argv.slice(2), root = ROOT, dir = BASELINES) {
  const update = argv.includes("--update");
  const list = argv.includes("--list");
  const problems = [];
  const notes = [];
  let left = 0;
  for (const target of lintedTargets(root)) {
    const findings = lintTarget(target, root);
    left += findings.length;
    if (list) for (const f of findings) console.log(`${f.file}:${f.line}  ${f.text}`);
    if (update) {
      const path = baselinePath(target.name, dir);
      if (findings.length === 0) rmSync(path, { force: true });
      else writeFileSync(path, `${JSON.stringify({ icon: findings.length }, null, 2)}\n`);
      continue;
    }
    const { problem, note } = compare(target.name, findings.length, readBaseline(target.name, dir));
    if (problem) problems.push(problem);
    if (note) notes.push(note);
  }
  for (const note of notes)
    console.log(`icon-lint: ${note} (lower it: node scripts/icon-lint.mjs --update)`);
  for (const problem of problems) console.error(`icon-lint: ${problem}`);
  if (problems.length === 0)
    console.log(`icon-lint: every target within its baseline (${left} icons left)`);
  else console.error("  (node scripts/icon-lint.mjs --list names each; docs/design-system.md)");
  return problems.length === 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href && !run()) process.exit(1);
