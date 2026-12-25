import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, posix, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { plan, readByPages, readByRust, readByVitest } from "./verify/plan.mjs";
import { recipe, runAll, tracks } from "./verify/tracks.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** Recipes as just prints them: the kinds of lines there are, one or two of each. */
const RECIPES = {
  check: [
    "cargo fmt --all -- --check",
    "cargo clippy --all-targets -- -D warnings",
    "node scripts/warm-target.mjs give -- clippy --all-targets",
    "cargo clippy --lib --bins -- -D warnings -D clippy::panic",
    "pnpm exec biome ci .",
  ],
  shell: [
    "cargo clippy -p desk-shell --all-targets -- -D warnings",
    "node scripts/warm-target.mjs give -- clippy -p desk-shell --all-targets",
    "cargo clippy -p desk-shell --lib --bins -- -D warnings -D clippy::panic",
    "cargo test -p desk-shell",
    "node scripts/warm-target.mjs give -- test --no-run -p desk-shell",
  ],
};
const CORE = "crates/desk-core/src/lib.rs";
const commands = (files) => tracks(RECIPES, plan(files)).flat();

/** The tracked files that `globs` match. */
function tracked(...globs) {
  const listed = execFileSync("git", ["ls-files", "-z", "--", ...globs], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 26,
  });
  return listed.split("\0").filter((file) => file && existsSync(join(root, file)));
}

/** The paths of this repository that the string literals of `files` name, each with a file that does. */
function named(files) {
  const found = new Map();
  for (const file of files) {
    const text = readFileSync(join(root, file), "utf8").replace(/^\s*(?:\/\/|\*).*$/gm, "");
    for (const [, , said] of text.matchAll(
      /(["'`])((?:\.{1,2}\/)*[\w@.-]+(?:\/[\w@.-]+)+)\/?\1/g,
    )) {
      // From the file itself, or from the root behind any number of steps up.
      const from = [posix.join(dirname(file), said), said.replace(/^(?:\.\.?\/)+/, "")];
      const path = from.find((one) => !one.startsWith(".") && existsSync(join(root, one)));
      if (!path) continue;
      // Of a folder any file may be read.
      const folder = statSync(join(root, path)).isDirectory();
      found.set(folder ? `${path}/any.json` : path, file);
    }
  }
  return found;
}

test("no check is left out of a change to a file that its tests name", () => {
  // Named, and not read: a count for a report, and a command in a message.
  const unread = ["docs/adr/any.json", "scripts/eris-voice/build.mjs"];
  const cases = [
    [readByRust, tracked("crates/*.rs", "desktop/desk/shell/*.rs", "examples/*.rs")],
    [readByVitest, tracked("*.test.ts")],
    [readByPages, tracked("packages/runtime/e2e/*.ts", ":!packages/runtime/e2e/perf/")],
  ];
  for (const [reads, tests] of cases) {
    const missed = [...named(tests)].filter(([path]) => !reads(path) && !unread.includes(path));
    assert.deepEqual(missed, [], `${reads.name} must cover these; verify/plan.mjs`);
  }
});

test("a script that a Rust test runs is read with the files of its own folder", () => {
  const parts = tracked("scripts/eval-eris/*", "scripts/cef-package/*");
  assert.deepEqual([...new Set(parts.map((file) => dirname(file)))].sort(), [
    "scripts/cef-package",
    "scripts/eval-eris",
  ]);
  assert.deepEqual(
    parts.filter((file) => !readByRust(file)),
    [],
  );
  assert.equal(readByRust("scripts/eval-eris.test.mjs"), false);
});

test("a change to a document runs the static checks alone", () => {
  const { rust, shell, vitest, pages, byHand } = plan(["docs/adr/0001-monorepo.md", "README.md"]);
  assert.deepEqual([rust, shell, vitest, pages, byHand], [false, false, false, [], []]);
  const names = commands(["README.md"]).map(({ name }) => name);
  assert.deepEqual(names, ["fmt", "biome ci .", "the scripts' tests"]);
});

test("a change to the core brings the Rust checks and the shell's, one to its tests not the shell's", () => {
  const core = plan(["crates/desk-core/src/lib.rs"]);
  assert.deepEqual([core.rust, core.shell, core.pages], [true, true, []]);
  const tests = plan(["crates/desk-core/tests/fs.rs"]);
  assert.deepEqual([tests.rust, tests.shell, tests.vitest], [true, false, false]);
});

test("a change to the palette's files brings the shell's checks, which embed them; another app's does not", () => {
  // The shell serves the palette from its own binary (palette_assets.rs), and its test reads every
  // file of the palette's ui/ and messages/: a file added there alone is caught before the push.
  for (const file of ["apps/palette/ui/row.js", "apps/palette/messages/ko.json"])
    assert.equal(plan([file]).shell, true, file);
  for (const file of ["apps/launcher/ui/model.js", "apps/palette/ui/main.test.ts"])
    assert.equal(plan([file]).shell, false, file);
});

test("code of one system brings the lints for the others", () => {
  const file = "crates/desk-sys/src/trash.rs";
  assert.equal(plan([file], () => '#[cfg(target_os = "windows")]\nfn a() {}').systems, true);
  assert.equal(plan([file], () => "#[cfg(not(unix))]").systems, true);
  assert.equal(plan([file], () => "#[cfg(test)]\nmod tests {}").systems, false);
  assert.equal(plan(["docs/a.md"], () => "cfg(windows)").systems, false);
  const systems = tracks(RECIPES, { ...plan([file]), systems: true }).flat();
  assert.equal(systems.at(-2)?.name, "just check-targets");
});

test("a changed spec of the runtime e2e runs alone, and all of them for what its pages are made of", () => {
  assert.deepEqual(plan(["packages/runtime/e2e/desk.spec.ts"]).pages, ["e2e/desk.spec.ts"]);
  for (const file of [
    "packages/runtime/e2e/fixture/shell.ts",
    "packages/runtime/e2e/__snapshots__/desk.spec.ts/a.txt",
    "packages/ui/src/tokens.css",
    "apps/notes/ui/main.js",
    "crates/desk-wm/src/lib.rs",
  ])
    assert.equal(plan(["packages/runtime/e2e/desk.spec.ts", file]).pages, "all", file);
  assert.deepEqual(plan(["apps/notes/tests/notes.test.ts"]).pages, []);
});

test("beside cargo vitest takes half of the computer, and the pages' tests wait for it", () => {
  const web = (files) =>
    tracks(RECIPES, plan(files))
      .filter(([first]) => /^(?:vitest|just test-e2e)$/.test(first?.name ?? ""))
      .map((track) => track.map(({ line }) => line));
  const half = "pnpm exec vitest run --maxWorkers=50%";
  assert.deepEqual(web(["packages/ui/src/tokens.css"]), [[half, "just test-e2e"]]);
  assert.deepEqual(web([CORE]), [[half]]);
  assert.deepEqual(web(["packages/runtime/src/index.test.ts"]), [["pnpm exec vitest run"]]);
  assert.deepEqual(web(["packages/runtime/e2e/desk.spec.ts"]), [
    ["just test-e2e e2e/desk.spec.ts"],
  ]);
});

test("what only the desk shows is named, to run by hand", () => {
  const app = "just build-shell && DESK_COMPOSITOR_HEADLESS=1 just test-app-e2e";
  assert.deepEqual(plan(["desktop/desk/shell/src/web_host/popup_screen.rs"]).byHand, [
    app,
    "just perf-motion",
  ]);
  assert.deepEqual(plan(["apps/notes/ui/main.js"]).byHand, [app]);
  assert.deepEqual(plan(["packages/runtime/src/index.test.ts"]).byHand, []);
});

const missing = spawnSync("just", ["--version"]).error;
const real = { skip: missing && "just is not on this machine" };
test(
  "where Rust's library for another system is not here, the lints for it are in the plan all the same",
  real,
  (t) => {
    // A rustup that has added no library, found before the computer's own.
    const dir = mkdtempSync(join(tmpdir(), "verify-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, "rustup"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const said = spawnSync(process.execPath, ["scripts/verify.mjs", "--all", "--plan"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PATH: [dir, process.env.PATH].join(delimiter) },
    });
    assert.equal(said.status, 0, said.stderr);
    // Left out, they were named at the end as work by hand, under "all passed". In the plan the
    // command runs, and says itself which library to add (check-targets.test.mjs).
    assert.match(said.stdout, /^ +(?:then )?just --no-deps check-targets$/m);
    assert.doesNotMatch(said.stdout, /^by hand, for this change: just check-targets$/m);
    assert.match(said.stdout, /^by hand, for this change: just perf-motion$/m);
  },
);

test(
  "every command of `just check` and `just check-shell` runs once, under a name of its own",
  real,
  () => {
    const recipes = { check: recipe("check", root), shell: recipe("check-shell", root) };
    const all = tracks(recipes, plan([CORE])).flat();
    const said = all.flatMap(({ line }) => line.split(" && "));
    const meant = [...recipes.check, ...recipes.shell].flatMap((line) => line.split(" && "));
    assert.ok(meant.length > 20);
    assert.deepEqual(
      meant.filter((line) => said.filter((one) => one === line).length !== 1),
      [],
    );
    assert.equal(new Set(all.map(({ name }) => name)).size, all.length);
  },
);

test("lints with the same flags follow each other, and what a build keeps goes with it", () => {
  const cargo = tracks(RECIPES, plan([CORE])).find((track) => track.length > 1) ?? [];
  const [check, shell] = [RECIPES.check, RECIPES.shell];
  assert.deepEqual(
    cargo.map(({ line }) => line),
    [
      `${check[1]} && ${check[2]}`,
      `${shell[0]} && ${shell[1]}`,
      check[3],
      shell[2],
      `${shell[3]} && ${shell[4]}`,
    ],
  );
});

test("the lints wait for the tests' build and not for the tests", async () => {
  const cargo = tracks(RECIPES, plan([CORE])).filter(([first]) =>
    /^clippy|test-rust/.test(first?.name ?? ""),
  );
  const said = [];
  await runAll(cargo, async ({ name }, built) => {
    said.push(name);
    if (name !== "just test-rust") return;
    await new Promise((done) => setTimeout(done, 20));
    said.push("built");
    built();
    await new Promise((done) => setTimeout(done, 60));
    said.push("tested");
  });
  const lints = ["clippy 1", "clippy 2", "clippy 3", "clippy 4", "test -p desk-shell"];
  assert.deepEqual(said, ["just test-rust", "built", ...lints, "tested"]);
});

test("a build that fails holds nobody up", async () => {
  const said = [];
  const waits = [{ name: "lint", line: "", after: "tests" }];
  await runAll([[{ name: "tests", line: "" }], waits], async ({ name }) => said.push(name));
  assert.deepEqual(said, ["tests", "lint"]);
});
