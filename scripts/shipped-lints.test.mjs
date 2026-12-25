// What holds for the Rust code that ships and that a compiler alone does not check (#911).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "..");
const LINTS = [
  "clippy::unwrap_used",
  "clippy::expect_used",
  "clippy::panic",
  "clippy::disallowed_methods",
];
const PRINTS = "clippy::print_stderr";
/** What a root says whose crate reports to the log alone. */
const QUIET = `#![cfg_attr(not(test), deny(${PRINTS}))]`;

/** The commands of the justfile's recipe `name`. */
function recipe(name) {
  const lines = readFileSync(join(root, "justfile"), "utf8").split("\n");
  const at = lines.findIndex((line) => line.startsWith(`${name}:`));
  assert.notEqual(at, -1, `the justfile has no recipe ${name}`);
  const body = lines.slice(at + 1);
  const end = body.findIndex((line) => !/^\s+\S/.test(line));
  return body.slice(0, end).map((line) => line.trim());
}

/** The tracked Rust sources of every crate and the shell, without their `tests` folders. */
function sources() {
  const globs = ["crates/*/src/*.rs", "desktop/desk/shell/src/*.rs"];
  const listed = execFileSync("git", ["ls-files", "-z", "--", ...globs], { cwd: root });
  const paths = listed.toString().split("\0").filter(Boolean);
  return paths.map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
}

/** The attributes in `text` that set the level of one of the lints. */
function levels(text) {
  const attributes = text.match(/#!?\[(?:"(?:[^"\\]|\\.)*"|[^\]"])*\]/g) ?? [];
  const lints = [...LINTS, PRINTS];
  return attributes.filter(
    (attribute) => attribute !== QUIET && lints.some((lint) => attribute.includes(lint)),
  );
}

/** Whether `attribute` expects its lint and says why. */
function reasoned(attribute) {
  return /^#!?\[expect\(/.test(attribute) && /\breason\s*=\s*"[^"]*\w{2}[^"]*"/.test(attribute);
}

/** Each `Result<…, String>` in `text`, whatever is in its first part and however it is laid out. */
function textErrors(text) {
  return [...text.matchAll(/\bResult\s*</g)].flatMap((open) => {
    const start = open.index + open[0].length;
    const parts = [""];
    let depth = 1;
    let at = start;
    for (; at < text.length; at += 1) {
      const char = text[at];
      if ("<([{".includes(char)) depth += 1;
      else if (")]}".includes(char) || (char === ">" && text[at - 1] !== "-")) depth -= 1;
      if (depth === 0) break;
      if (char === "," && depth === 1) parts.push("");
      else parts[parts.length - 1] += char;
    }
    const error = parts[1]?.trim().split("::").at(-1);
    return error === "String" ? [text.slice(open.index, at + 1)] : [];
  });
}

test("the checks deny unwrap, expect, panic and reading the environment in code that ships", () => {
  const denied = ["warnings", ...LINTS].map((lint) => `-D ${lint}`).join(" ");
  // `check` names the workspace: cef-bzip2 is no default member, and only the shell needs it.
  const checks = { check: "--workspace --exclude desk-shell", "check-shell": "-p desk-shell" };
  for (const [name, crates] of Object.entries(checks)) {
    const command = `cargo clippy ${crates} --lib --bins --all-features -- ${denied}`;
    assert.ok(recipe(name).includes(command), `just ${name} does not run: ${command}`);
  }
});

test("an expect that stays says why", () => {
  assert.deepEqual(
    levels(`#![allow(clippy::panic)] #[allow(dead_code)]
      #[expect(clippy::unwrap_used)]
      #[expect(
        clippy::expect_used,
        reason = "a [list] of \\"constants\\""
      )]`).map(reasoned),
    [false, false, true],
  );
  const found = sources().flatMap(({ path, text }) =>
    levels(text).map((attribute) => ({ path, attribute })),
  );
  assert.deepEqual(
    found.filter(({ attribute }) => !reasoned(attribute)),
    [],
  );
  // DESK_E2E_PANIC panics on purpose, so a scan that finds none has read nothing.
  const onPurpose = found.filter(({ path }) => path === "crates/desk-boot/src/ready.rs");
  assert.equal(onPurpose.length, 1);
});

test("no public function of the updater or the app host answers a text error", () => {
  assert.deepEqual(
    textErrors(`Result<Vec<u8>, String> Result<(), UpdateError> Result<String, E>
      Result<Box<dyn Fn(u8) -> Result<(), String>>, E> io::Result<String>
      Result<
        (String, u8),
        std::string::String,
      >`).map((found) => found.replace(/\s+/g, " ")),
    [
      "Result<Vec<u8>, String>",
      "Result<(), String>",
      "Result< (String, u8), std::string::String, >",
    ],
  );
  // None of their functions does, public or not.
  const crates = ["crates/desk-app-host/src/", "crates/desk-update/src/"];
  const read = sources().filter(({ path }) => crates.some((crate) => path.startsWith(crate)));
  const found = read.flatMap(({ path, text }) =>
    textErrors(text).map((result) => `${path}: ${result}`),
  );
  assert.deepEqual(found, []);
  // Each answers its own, so a scan without them has read nothing.
  for (const own of ["Result<(), HarnessError>", "Result<(), UpdateError>"]) {
    assert.ok(
      read.some(({ text }) => text.includes(own)),
      own,
    );
  }
});

test("the shell and desk-boot do not print to stderr", () => {
  const folders = ["crates/desk-boot/src/", "desktop/desk/shell/src/"];
  const own = sources().filter(({ path }) => folders.some((folder) => path.startsWith(folder)));
  // Each root denies it: a lint of the command line would have clippy check every crate once more.
  const roots = own.filter(({ path }) => /\/src\/(?:lib|main|bin\/[^/]+)\.rs$/.test(path));
  assert.equal(roots.length, 4);
  assert.deepEqual(
    roots.filter(({ text }) => !text.split("\n").includes(QUIET)).map(({ path }) => path),
    [],
  );
  // The lint sees the macros only. One function writes to it without them, for what must be there.
  const direct = own.filter(({ text }) => /\bstderr\(\)/.test(text));
  assert.deepEqual(
    direct.map(({ path }) => path),
    ["crates/desk-boot/src/report.rs"],
  );
});
