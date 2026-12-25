// The justfile's recipes as the guides use them, through `just --dry-run`: nothing here starts the app.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { delimiter, join, resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "..");
/** Launch Services makes Desk the owner of macOS privacy requests and keeps its terminal output. */
const MAC = "exec bash scripts/dev-macos.sh";
const DEBUG = "exec target/debug/endue-desk";
const missing = spawnSync("just", ["--version"]).error;
const skip = missing ? `just is not installed (${missing.message}); CI runs this test` : false;

/** What `just <recipe>` would run, as `just --dry-run` prints it, with the environment given. */
function dryRun(env, recipe = "dev", deps = false) {
  const base = { ...process.env };
  delete base.DESK_DEV_APPS;
  const args = ["--justfile", join(root, "justfile"), "--dry-run", ...(deps ? [] : ["--no-deps"])];
  const run = spawnSync("just", [...args, recipe], {
    cwd: root,
    env: { ...base, ...env },
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr);
  return `${run.stdout}${run.stderr}`.trim();
}

/** The variables that script hands the app: bash runs its exports with `env` in place of the app. */
function appEnv(script) {
  const lines = script.split("\n");
  assert.ok(
    lines.some((line) => line.includes(MAC)),
    `just dev no longer runs ${MAC}:\n${script}`,
  );
  assert.equal(lines.at(-1), DEBUG, `just dev no longer ends with ${DEBUG}:\n${script}`);
  const exports = lines.filter((line) => line.startsWith("export ")).join("\n");
  const run = spawnSync("bash", ["-c", `${exports}\nenv -0`], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return Object.fromEntries(
    run.stdout
      .split("\0")
      .filter(Boolean)
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
  );
}

// just joins its own paths with "/", so on Windows they mix separators: compare them resolved.
test("just dev loads app-hello-ui and app-hello-view by default", { skip }, () => {
  const env = appEnv(dryRun({}));
  const folders = env.DESK_DEV_APPS.split(delimiter).map((folder) => resolve(folder));
  assert.deepEqual(folders, [
    join(root, "examples/app-hello-ui"),
    join(root, "examples/app-hello-view"),
  ]);
  assert.equal(resolve(env.DESK_APP_DIRS), join(root, "apps"));
});

test("just dev loads the dev app folder the caller names in DESK_DEV_APPS", { skip }, () => {
  for (const folder of ["/some/folder", "/tmp/my apps/a $HOME 'theme'"]) {
    const env = appEnv(dryRun({ DESK_DEV_APPS: folder }));
    assert.equal(env.DESK_DEV_APPS, folder);
    assert.equal(resolve(env.DESK_APP_DIRS), join(root, "apps"));
  }
});

test("just dev builds the CEF desk first, and dev-shell is the same recipe", { skip }, () => {
  const all = dryRun({}, "dev", true);
  assert.match(all, /^cargo build -p desk-shell .*--bins$/mu, "build-shell runs before the desk");
  assert.doesNotMatch(all, /tauri/iu, "no Tauri left in the recipe (#97)");
  assert.equal(dryRun({}, "dev-shell"), dryRun({}, "dev"));
});

/** What `just build-shell` compiles: the shell, on macOS its bundler, and the `desk` CLI. */
const BUILT = [
  "desk-shell",
  ...(process.platform === "darwin" ? ["desk-shell-bundle"] : []),
  "desk-cli",
];

test("build-shell compiles the shell, its bundler and the CLI in one command", { skip }, () => {
  // By itself, each would have cargo compile what it shares with the shell once more.
  const commands = dryRun({}, "build-shell").split("\n");
  const builds = commands.filter((line) => /\bcargo \w/u.test(line));
  assert.deepEqual(builds, [`cargo build ${BUILT.map((name) => `-p ${name}`).join(" ")} --bins`]);
  assert.ok(
    commands.some((line) => line.includes('/debug/desk-shell-bundle" target/bundle debug')),
    "the bundler that build made lays the app out",
  );
});

test("what is built with the shell asks for no feature the shell does without", () => {
  // One that did would have cargo compile the shell's crates again when the shell is built alone.
  const features = (...crates) => {
    const args = ["tree", "--locked", "--prefix", "none", "--format", "{p}|{f}"];
    const run = spawnSync("cargo", [...args, ...crates.flatMap((name) => ["-p", name])], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    assert.equal(run.status, 0, run.stderr);
    return new Set(run.stdout.split("\n").map((line) => line.replace(/ \(\*\)$/u, "")));
  };
  const shell = features("desk-shell");
  assert.ok(shell.size > 300, "the shell's crates");
  const added = [...features(...BUILT)].filter((line) => !shell.has(line));
  const own = [...BUILT.slice(1), "desk-mcp"].sort();
  assert.deepEqual(added.map((line) => line.split(" ")[0]).sort(), own);
});

test("just example runs an example on the compositor desk, a native one first", { skip }, () => {
  const args = ["--justfile", join(root, "justfile"), "--dry-run", "--no-deps"];
  const run = spawnSync("just", [...args, "example", "app-native-wgpu"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr);
  const script = `${run.stdout}${run.stderr}`.trim();
  assert.match(script, /^node scripts\/example\.mjs build 'app-native-wgpu'$/mu);
  const env = appEnv(script);
  assert.equal(env.DESK_COMPOSITOR, "1");
  assert.equal(resolve(env.DESK_DEV_APPS), join(root, "examples/app-native-wgpu"));
  assert.equal(resolve(env.DESK_APP_DIRS), join(root, "apps"));
});
