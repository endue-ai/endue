#!/usr/bin/env node
// type-lint: the text roles of endue.ai/design (docs/design-system.md, "Text and icons", LK-04). UI
// text is `text-sm` (14px), secondary text `text-xs` (12px) in `text-muted`, and `text-2xs` (11px)
// only for count badges, rail labels and calendar axes. This counts, in each app's stylesheets (and
// the <style> of its pages), the shell's and the examples':
//
//   derived  a text size worked out in page CSS (`calc(var(--desk-text-sm) - 1px)`), not a role
//   2xs      11px or less outside a badge, a count, a rail or an axis
//   small    12px or less on body text: a rule that sets it and leaves the colour the text's (a
//            status line in its status's text colour is secondary text, as text-muted is)
//
// A dense view (a table, the terminal, a code editor) keeps its sizes: a `type: dense` comment marks
// it, in the file's first comment for the whole file, else on a rule's line, the line before it or
// inside it. `type: miniature` marks a picture of a page drawn smaller (a theme's card, a design
// system's specimen, a proposal's ghost window) the same way. `type: label` marks a rule that is a badge, a count, a rail label or an axis by another
// name. A document's own text (a run of a Word file) lives in scripts and is not read here.
//
//   node scripts/type-lint.mjs            check every target against its baseline (just check)
//   node scripts/type-lint.mjs --update   write the baselines as the code stands
//   node scripts/type-lint.mjs --list     print every finding
//
// Ratchet, as ui-lint's: scripts/type-lint-baseline/<target>.json holds how many of each rule a
// target may still have; a target with no baseline must have none.
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, targets } from "./ui-lint.mjs";

export const BASELINES = join(ROOT, "scripts/type-lint-baseline");
export const RULES = ["derived", "2xs", "small"];
const DENSE = /type:\s*(dense|miniature)/;
const LABEL = /type:\s*label/;
/** The colours of secondary text: muted, or a status's own text colour (an error under a field). */
const SECONDARY =
  /--desk-(text-muted|(danger|warning|success|info|attention|status-attention)-text)\b/;
const SKIP_DIRS = new Set(["vendor", "node_modules", "dist", "tests", "e2e", "lib", "test-dom"]);
/** Where 11px belongs: a count badge, a rail label, a calendar or chart axis. */
const LABEL_PLACE = /badge|count|rail|axis/i;
/** The size of each text role in px, as `@endue-ai/ui` sets it before a theme's scale. */
const ROLE_PX = {
  "2xs": 11,
  xs: 12,
  sm: 14,
  base: 16,
  md: 16,
  lg: 18,
  xl: 20,
  "2xl": 24,
  "3xl": 32,
  "4xl": 40,
  brief: 32,
};

/** A size value's px before a theme scales it, or undefined when it is relative (em, %, inherit). */
export function pxOf(value) {
  const v = value.trim().toLowerCase();
  const role = /^var\(--desk-text-([0-9a-z]+)\s*(,[^)]*)?\)$/.exec(v);
  if (role) return ROLE_PX[role[1]];
  const px = /^(\d*\.?\d+)px$/.exec(v);
  if (px) return Number(px[1]);
  const pt = /^(\d*\.?\d+)pt$/.exec(v);
  if (pt) return (Number(pt[1]) * 4) / 3;
  return undefined;
}

/** The size in a `font` shorthand: the part before its line height or family. */
function shorthandSize(value) {
  const head = value.split("/")[0]?.trim() ?? "";
  const words = head.match(/calc\([^;]*?\)(?=\s|$)|var\([^)]*\)|\S+/g) ?? [];
  return words.find((w) => /^(calc\(|var\(--desk-text|\d*\.?\d+(px|pt|em|rem|%)$)/.test(w));
}

/** What one rule breaks, from its declarations and where it sits. */
export function judgeRule({ selector, size, color, dense, label }) {
  if (size === undefined) return [];
  if (/calc\(/.test(size) && /--desk-text|\d(px|pt)/.test(size)) return ["derived"];
  const px = pxOf(size);
  if (px === undefined || dense) return [];
  if (px <= 11) return label || LABEL_PLACE.test(selector) ? [] : ["2xs"];
  if (px <= 12 && !SECONDARY.test(color ?? "")) return ["small"];
  return [];
}

/** Findings in a stylesheet: { line, rule, text }. `offset` shifts line numbers (for <style>). */
export function lintCss(source, offset = 0) {
  const marks = [];
  const text = source.replace(/\/\*[\s\S]*?\*\//g, (comment, at) => {
    marks.push({ at, comment });
    return comment.replace(/[^\n]/g, " ");
  });
  // The file's first comment, before any rule, speaks for the whole file.
  const firstRule = text.indexOf("{");
  const head = marks[0];
  const fileDense =
    head !== undefined && (firstRule < 0 || head.at < firstRule) && DENSE.test(head.comment);
  const lineOf = (at) => text.slice(0, at).split("\n").length;
  const markedLines = (re) =>
    new Set(marks.filter((m) => re.test(m.comment)).map((m) => lineOf(m.at)));
  const denseLines = markedLines(DENSE);
  const labelLines = markedLines(LABEL);
  const lines = text.split("\n");
  const findings = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{") {
      const line = lineOf(i);
      const alone = (l) => (lines[l - 1] ?? "").trim() === "";
      const near = (set) => set.has(line) || (set.has(line - 1) && alone(line - 1));
      const parent = stack.at(-1);
      stack.push({
        line,
        selector: text.slice(start, i).trim(),
        dense: fileDense || parent?.dense || near(denseLines),
        label: parent?.label || near(labelLines),
        open: i,
      });
      start = i + 1;
    } else if (ch === ";" || ch === "}") {
      const decl = text.slice(start, i);
      const colon = decl.indexOf(":");
      const rule = stack.at(-1);
      if (colon > 0 && rule) {
        const prop = decl.slice(0, colon).trim().toLowerCase();
        // `!important` does not change the size a rule sets.
        const value = decl
          .slice(colon + 1)
          .replace(/!\s*important\s*$/i, "")
          .trim();
        if (prop === "font-size") rule.size = value;
        else if (prop === "font") rule.size = shorthandSize(value) ?? rule.size;
        else if (prop === "color") rule.color = value;
        if (prop === "font-size" || prop === "font")
          rule.sizeLine = lineOf(start + decl.search(/\S/));
      }
      if (ch === "}" && rule) {
        stack.pop();
        const inside = (set) => [...set].some((l) => l > rule.line && l <= lineOf(i));
        const own = {
          ...rule,
          dense: rule.dense || inside(denseLines),
          label: rule.label || inside(labelLines),
        };
        for (const broken of judgeRule(own))
          findings.push({
            line: (rule.sizeLine ?? rule.line) + offset,
            rule: broken,
            text: `${rule.selector.replace(/\s+/g, " ").slice(0, 60)} { ${rule.size} }`,
          });
      }
      start = i + 1;
    }
  }
  return findings;
}

/** Findings in a page: the stylesheets in its <style> elements. */
export function lintHtml(source) {
  const findings = [];
  for (const match of source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const at = (match.index ?? 0) + match[0].indexOf(">") + 1;
    findings.push(...lintCss(match[1] ?? "", source.slice(0, at).split("\n").length - 1));
  }
  return findings;
}

function files(root, dir) {
  const out = [];
  const walk = (abs) => {
    for (const name of readdirSync(abs).sort()) {
      const path = join(abs, name);
      if (statSync(path).isDirectory()) {
        if (!SKIP_DIRS.has(name)) walk(path);
      } else if (/\.(css|html)$/.test(name)) out.push(path);
    }
  };
  if (existsSync(join(root, dir))) walk(join(root, dir));
  return out;
}

/** Every finding of one target, as { file, line, rule, text }. */
export function lintTarget(target, root = ROOT) {
  return target.dirs
    .flatMap((dir) => files(root, dir))
    .flatMap((path) => {
      const source = readFileSync(path, "utf8");
      const found = path.endsWith(".css") ? lintCss(source) : lintHtml(source);
      return found.map((f) => ({ file: relative(root, path).split(sep).join("/"), ...f }));
    });
}

/** The targets: every app page, the shell and the examples. @endue-ai/ui defines the roles. */
export const lintedTargets = (root = ROOT) => targets(root).filter((t) => t.name !== "_ui");

const baselinePath = (name, dir) => join(dir, `${name}.json`);
export function readBaseline(name, dir = BASELINES) {
  const path = baselinePath(name, dir);
  const saved = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  return Object.fromEntries(RULES.map((rule) => [rule, saved[rule] ?? 0]));
}

/** Counts above the baseline fail; counts below it only ask for a lower baseline. */
export function compare(name, have, allowed) {
  const problems = [];
  const notes = [];
  for (const rule of RULES) {
    const [h, a] = [have[rule] ?? 0, allowed[rule] ?? 0];
    if (h > a) problems.push(`${name}: ${h} ${rule} text size(s), baseline allows ${a}`);
    else if (h < a) notes.push(`${name}: ${h} ${rule} text size(s), below the baseline's ${a}`);
  }
  return { problems, notes };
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
    if (list) for (const f of findings) console.log(`${f.file}:${f.line}  ${f.rule}  ${f.text}`);
    const have = Object.fromEntries(
      RULES.map((rule) => [rule, findings.filter((f) => f.rule === rule).length]),
    );
    if (update) {
      const path = baselinePath(target.name, dir);
      const kept = Object.fromEntries(Object.entries(have).filter(([, n]) => n > 0));
      if (Object.keys(kept).length === 0) rmSync(path, { force: true });
      else writeFileSync(path, `${JSON.stringify(kept, null, 2)}\n`);
      continue;
    }
    const result = compare(target.name, have, readBaseline(target.name, dir));
    problems.push(...result.problems);
    notes.push(...result.notes);
  }
  for (const note of notes)
    console.log(`type-lint: ${note} (lower it: node scripts/type-lint.mjs --update)`);
  for (const problem of problems) console.error(`type-lint: ${problem}`);
  if (problems.length === 0)
    console.log(`type-lint: every target within its baseline (${left} text sizes left)`);
  else console.error("  (node scripts/type-lint.mjs --list names each; docs/design-system.md)");
  return problems.length === 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href && !run()) process.exit(1);
