// What holds for the Rust code that ships and that a compiler alone does not check (#911).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "..");
const LINTS = ["clippy::unwrap_used", "clippy::expect_used", "clippy::panic"];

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
  return attributes.filter((attribute) => LINTS.some((lint) => attribute.includes(lint)));
}

/** Whether `attribute` expects its lint and says why. */
function reasoned(attribute) {
  return /^#!?\[expect\(/.test(attribute) && /\breason\s*=\s*"[^"]*\w{2}[^"]*"/.test(attribute);
}

test("the checks deny unwrap, expect and panic in code that ships", () => {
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
