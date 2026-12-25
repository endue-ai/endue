#!/usr/bin/env node
// cast-lint: `x as u32` cuts what does not fit without a word, so a crate gains no cast to a number
// (#920). Use `From`, `try_from`, or a conversion that says what it does with the rest
// (desk-compositor's `convert`, desk-wm's `math`). The code that moves pixels is held to more:
// clippy's cast lints are on in it.
//
//   node scripts/cast-lint.mjs            check every crate against the baseline (just check)
//   node scripts/cast-lint.mjs --update   write the baseline as the code stands
//   node scripts/cast-lint.mjs --list     print every file that has some, and its count
//
// Ratchet: scripts/cast-baseline.json holds each crate's count, of the code that ships: no test,
// comment or string. A count only goes down.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const BASELINE = join(ROOT, "scripts/cast-baseline.json");
/** Where the crates of the product are. */
const DIRS = ["crates", "desktop/desk"];
const SKIP_DIRS = new Set(["node_modules", "target", "tests"]);
const TEST_FILE = /(^|_)tests?\.rs$/;
const CAST = /\bas\s+(?:[iu](?:8|16|32|64|128|size)|f(?:32|64))\b/g;
/** What is not code, in the order Rust reads it: a block comment is found by its start only. */
const NOT_CODE =
  /\/\/[^\n]*|\/\*|\b[bc]?r(#*)"[\s\S]*?"\1|\b[bc]?"(?:\\[\s\S]|[^"\\])*"|\bb?'(?:\\[^\n]+?|[^'\\\n])'|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[^\n]+?|[^'\\\n])'/g;

/** The source with its comments, strings and characters blank. */
function code(source) {
  let out = "";
  let at = 0;
  NOT_CODE.lastIndex = 0;
  for (let m = NOT_CODE.exec(source); m; m = NOT_CODE.exec(source)) {
    const end = m[0] === "/*" ? blockEnd(source, m.index) : m.index + m[0].length;
    out += `${source.slice(at, m.index)} `;
    at = end;
    NOT_CODE.lastIndex = end;
  }
  return out + source.slice(at);
}

/** Where the block comment at `at` ends: Rust's nest. */
function blockEnd(source, at) {
  const mark = /\/\*|\*\//g;
  mark.lastIndex = at;
  let depth = 0;
  for (let m = mark.exec(source); m; m = mark.exec(source)) {
    depth += m[0] === "/*" ? 1 : -1;
    if (depth === 0) return mark.lastIndex;
  }
  return source.length;
}

/** The code without the items that are only in a test: up to their `;`, or the end of their block. */
function shipped(text) {
  const attribute = /#\[(?:test|cfg\(test\)|cfg\(all\(test\b[^\]]*)\]/g;
  let out = "";
  let at = 0;
  for (let m = attribute.exec(text); m; m = attribute.exec(text)) {
    out += text.slice(at, m.index);
    at = itemEnd(text, attribute.lastIndex);
    attribute.lastIndex = at;
  }
  return out + text.slice(at);
}

/** Where the item after `at` ends. */
function itemEnd(text, at) {
  const opened = [];
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if ("([{".includes(c)) opened.push(c);
    else if (")]}".includes(c)) {
      if (opened.pop() === "{" && opened.length === 0) return i + 1;
    } else if (c === ";" && opened.length === 0) return i + 1;
  }
  return text.length;
}

/** How many casts to a number a source's shipped code holds. */
export function count(source) {
  return shipped(code(source)).match(CAST)?.length ?? 0;
}

/** The Rust sources under `dir`, its tests left out. */
function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : sources(path);
    return entry.name.endsWith(".rs") && !TEST_FILE.test(entry.name) ? [path] : [];
  });
}

/** The directories under `dir` that hold a crate. */
function crates(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory() || SKIP_DIRS.has(entry.name)) return [];
    const path = join(dir, entry.name);
    return existsSync(join(path, "Cargo.toml")) ? [path] : crates(path);
  });
}

const name = (root, path) => relative(root, path).split(sep).join("/");

/** Every crate's count, by its path from `root`. */
export function scan(root = ROOT) {
  const all = DIRS.map((dir) => join(root, dir))
    .filter(existsSync)
    .flatMap(crates);
  const counted = all.map((crate) => {
    const src = join(crate, "src");
    const files = existsSync(src) ? sources(src) : [];
    const n = files.reduce((sum, file) => sum + count(readFileSync(file, "utf8")), 0);
    return [name(root, crate), n];
  });
  return Object.fromEntries(counted.sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** What fails: a count that is not its crate's, and a crate in only one of the two. */
export function compare(found, baseline) {
  const problems = [];
  for (const [crate, n] of Object.entries(found)) {
    const allowed = baseline[crate];
    if (allowed === undefined) problems.push(`${crate}: a new crate; list it (--update)`);
    else if (n > allowed)
      problems.push(
        `${crate}: ${n} casts to a number, the baseline allows ${allowed}; use From, try_from or a conversion that says what does not fit (--list finds them)`,
      );
    else if (n < allowed)
      problems.push(
        `${crate}: ${n} casts to a number, the baseline says ${allowed}; lower it (--update)`,
      );
  }
  for (const crate of Object.keys(baseline))
    if (!(crate in found)) problems.push(`${crate}: gone; take it off the list (--update)`);
  return problems;
}

function main(args) {
  if (args.includes("--list")) {
    for (const crate of Object.keys(scan()))
      for (const file of sources(join(ROOT, crate))) {
        const n = count(readFileSync(file, "utf8"));
        if (n > 0) console.log(`${n}\t${name(ROOT, file)}`);
      }
    return 0;
  }
  const found = scan();
  const total = Object.values(found).reduce((sum, n) => sum + n, 0);
  if (args.includes("--update")) {
    writeFileSync(BASELINE, `${JSON.stringify(found, null, 2)}\n`);
    console.log(`cast-lint: baseline written, ${total} casts to a number`);
    return 0;
  }
  const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : {};
  const problems = compare(found, baseline);
  for (const problem of problems) console.error(`cast-lint: ${problem}`);
  if (problems.length === 0) console.log(`cast-lint: no new cast to a number (${total} left)`);
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = main(process.argv.slice(2));
