// The rules on what the Rust workspace depends on (#921): the list of second versions in deny.toml,
// and what runs the check.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { TARGETS } from "./check-targets.mjs";
import { deny, INSTALL } from "./deny.mjs";
import { missingTools } from "./doctor.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (path) => readFileSync(join(root, path), "utf8");

/** The entries of deny.toml's skip list, one on each line. */
function skipped() {
  const list = /^skip = \[\n((?:.*\n)*?)\]$/m.exec(read("deny.toml"))?.[1] ?? "";
  const lines = list.split("\n").filter((line) => line && !/^\s*#/.test(line));
  assert.ok(lines.length, "deny.toml has a skip list");
  return lines.map((line) => {
    const entry = /^ {2}\{ crate = "([\w-]+)@(\d[^"]*)", reason = "([^"]*)" \},$/.exec(line);
    assert.ok(entry, `one version of a crate, with a reason: ${line}`);
    return { name: entry[1], version: entry[2], reason: entry[3] };
  });
}

/** The versions of `name` in Cargo.lock, the oldest first. */
function locked(name) {
  const entries = read("Cargo.lock").matchAll(/^name = "(.+)"\nversion = "(.+)"$/gm);
  const versions = [...entries].filter((entry) => entry[1] === name).map((entry) => entry[2]);
  return versions.sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

/** Runs the recipe on a machine with or without cargo-deny, where the check passes or not. */
function ran(checks, { installed = true, passes = true } = {}) {
  const commands = [];
  const printed = [];
  const code = deny(checks, {
    installed: () => installed,
    run(command, args) {
      commands.push([command, ...args].join(" "));
      return passes;
    },
    print: (line) => printed.push(line),
  });
  return { code, commands, printed: printed.join("\n") };
}

test("every name on the skip list has a reason", () => {
  assert.match(read("deny.toml"), /^multiple-versions = "deny"$/m);
  for (const { name, reason } of skipped()) assert.match(reason, /\w{3}/, name);
});

test("the list has no name that is in one version only in Cargo.lock", () => {
  for (const { name, version } of skipped()) {
    const versions = locked(name);
    assert.ok(versions.includes(version), `${name} ${version} is not in Cargo.lock: take it out`);
    assert.notEqual(versions.length, 1, `${name} is in one version only: take it out`);
    assert.notEqual(version, versions.at(-1), `${name} ${version} is the newest: list the others`);
  }
});

test("just check runs the checks that need no network, and the advisories have their own recipe", () => {
  const recipe = (name) =>
    new RegExp(`^${name}:.*\n((?: {4}.*\n)+)`, "m").exec(read("justfile"))?.[1] ?? "";
  const lines = recipe("check").split("\n");
  assert.ok(lines.includes("    node scripts/deny.mjs bans licenses sources"));
  assert.equal(recipe("deny-advisories"), "    node scripts/deny.mjs advisories\n");
});

test("the recipe runs cargo-deny, and fails with it", () => {
  const { code, commands } = ran(["bans", "sources"]);
  assert.equal(code, 0);
  assert.equal(commands.length, 1);
  assert.match(commands[0], /^cargo deny check .*\bbans sources$/);
  assert.equal(ran(["bans"], { passes: false }).code, 1);
});

test("an entry that names no second version any more fails the recipe", () => {
  const [command] = ran(["bans"]).commands;
  for (const lint of ["unmatched-skip", "unnecessary-skip"])
    assert.ok(command.includes(` -D ${lint} `), command);
});

test("without cargo-deny the recipe names the command that installs it and fails", () => {
  const { code, commands, printed } = ran(["bans"], { installed: false });
  assert.equal(code, 1);
  assert.deepEqual(commands, []);
  assert.match(INSTALL, /^cargo install --locked cargo-deny@\d+\.\d+\.\d+$/);
  assert.ok(printed.includes(INSTALL), printed);
});

test("just doctor names cargo-deny when it is missing", () => {
  const here = { nextest: () => true, targets: () => TARGETS };
  const said = missingTools({ ...here, cargoDeny: () => false }).join("\n");
  assert.match(said, /^doctor: cargo-deny /);
  assert.ok(said.includes(INSTALL), said);
  assert.deepEqual(missingTools({ ...here, cargoDeny: () => true }), []);
});
