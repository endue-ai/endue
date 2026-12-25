// The check of the other systems' builds (#924): what stands for a C toolchain, and what it runs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { checkTargets, installed, TARGETS } from "./check-targets.mjs";
import { missingTools } from "./doctor.mjs";

const root = resolve(import.meta.dirname, "..");
const standIn = (name) => join(root, "scripts/check-targets", name);

/** A folder for one test. */
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), "check-targets-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Runs the recipe on a host with `installed` targets, where a command `fails` or not. */
function ran({ installed = TARGETS, fails = () => false } = {}) {
  const printed = [];
  const commands = [];
  const code = checkTargets({
    installed: () => installed,
    run(command, args, env) {
      commands.push({ line: [command, ...args].join(" "), env });
      return !fails(args);
    },
    print: (line) => printed.push(line),
  });
  return { code, commands, printed: printed.join("\n") };
}

test("the stand-in C compiler makes the object its arguments name", (t) => {
  const dir = folder(t);
  for (const [name, spelt] of [
    ["unix.o", (path) => ["-o", path]],
    ["microsoft.obj", (path) => [`-Fo${path}`]],
    ["slash.obj", (path) => [`/Fo${path}`]],
  ]) {
    const path = join(dir, name);
    execFileSync(standIn("cc"), ["-O2", "-c", ...spelt(path), join(dir, "a.c")]);
    assert.ok(existsSync(path), name);
  }
});

test("the stand-in archiver makes the archive its arguments name", (t) => {
  const dir = folder(t);
  for (const [name, args] of [
    ["libunix.a", (path) => ["cq", path, join(dir, "a.o")]],
    ["microsoft.lib", (path) => [`-out:${path}`, "-nologo", join(dir, "a.o")]],
    ["slash.lib", (path) => ["/nologo", `/OUT:${path}`, join(dir, "a.o")]],
    // `cc` names a Microsoft archive as a Unix one too.
    ["both.a", (path) => [`-out:${path}`, join(dir, "other.a")]],
  ]) {
    const path = join(dir, name);
    execFileSync(standIn("ar"), args(path));
    assert.ok(existsSync(path), name);
  }
  assert.ok(!existsSync(join(dir, "other.a")));
});

test("the stand-in pkg-config answers a version and no flags", () => {
  const said = (...args) => execFileSync(standIn("pkg-config"), args).toString().trim();
  assert.match(said("--version"), /^\d+\.\d+/);
  assert.match(said("--modversion", "gtk+-3.0"), /^\d+\.\d+/);
  assert.equal(said("--libs", "--cflags", "gtk+-3.0 >= 3.24"), "");
});

test("it lints the members and the shell for Linux and for Windows, with the stand-ins", () => {
  const { code, commands } = ran();
  assert.equal(code, 0);
  assert.deepEqual(TARGETS, ["x86_64-unknown-linux-gnu", "x86_64-pc-windows-msvc"]);
  assert.deepEqual(
    commands.map(({ line }) => line),
    TARGETS.flatMap((target) => [
      `cargo clippy --all-targets --target ${target} -- -D warnings`,
      `cargo clippy -p desk-shell --features cef/dox --target ${target} -- -D warnings`,
    ]),
  );
  const { env } = commands[0];
  for (const name of ["CC", "CXX", "AR"])
    assert.ok(existsSync(env[`${name}_x86_64_unknown_linux_gnu`]), name);
  assert.ok(existsSync(env.PKG_CONFIG));
  assert.equal(env.PKG_CONFIG_ALLOW_CROSS, "1");
});

test("a target that does not pass fails it, and the other is still checked", () => {
  const linux = ran({ fails: (args) => args.includes(TARGETS[0]) });
  assert.equal(linux.code, 1);
  assert.match(linux.printed, /x86_64-unknown-linux-gnu/);
  assert.doesNotMatch(linux.printed, /windows/);
  assert.equal(linux.commands.length, 4);
});

test("a target rustup lacks is named with the command that adds it, and nothing is run", () => {
  const { code, commands, printed } = ran({ installed: [TARGETS[0]] });
  assert.equal(code, 1);
  assert.deepEqual(commands, []);
  assert.match(printed, /rustup target add x86_64-pc-windows-msvc$/m);
});

test("a computer without rustup has added no library, and that is no error", (t) => {
  const path = process.env.PATH;
  t.after(() => {
    process.env.PATH = path;
  });
  // A folder with nothing in it is all there is to look in.
  process.env.PATH = folder(t);
  assert.deepEqual(installed(), []);
});

test("just doctor names the command that adds a library rustup lacks", () => {
  const tools = { cargoDeny: () => true, nextest: () => true };
  const said = missingTools({ ...tools, targets: () => [TARGETS[0]] });
  assert.equal(said.length, 1);
  assert.match(
    said[0],
    /^doctor: Rust's library for a target is not here, and just check-targets /,
  );
  assert.match(said[0], /: rustup target add x86_64-pc-windows-msvc$/);
  // On a computer that never added one, both in one command.
  const [neither] = missingTools({ ...tools, targets: () => ["wasm32-wasip2"] });
  assert.match(neither, new RegExp(`: rustup target add ${TARGETS.join(" ")}$`));
  assert.deepEqual(missingTools({ ...tools, targets: () => [...TARGETS, "wasm32-wasip2"] }), []);
});

test("just check-targets runs it, and just check does not", () => {
  const justfile = readFileSync(join(root, "justfile"), "utf8");
  assert.match(
    justfile,
    /^check-targets: build-sdk build-ui\n {4}node scripts\/check-targets\.mjs$/m,
  );
  assert.equal(justfile.match(/check-targets\.mjs/g)?.length, 1);
});
