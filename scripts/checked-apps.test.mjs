// The apps whose own scripts are type-checked (#934): tsconfig.apps.json names them, and
// checked-apps.json keeps every one it ever named, so the list only grows.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const kept = JSON.parse(read("scripts/checked-apps.json"));

/** The repository's own tsc, on this machine's Node. */
function tsc(...args) {
  const bin = join(root, "node_modules/typescript/bin/tsc");
  return spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: "utf8" });
}

/** The tracked scripts in `folder`, but the vendored ones. */
function scripts(folder) {
  const listed = execFileSync("git", ["ls-files", "-z", "--", folder], { cwd: root });
  const paths = listed.toString().split("\0");
  return paths.filter((path) => /\.[cm]?js$/.test(path) && !/\/vendor\//.test(path));
}

/** The scripts in `folders` that the check does not read. */
function unchecked(...folders) {
  const { status, stdout } = tsc("-p", "tsconfig.apps.json", "--listFilesOnly");
  assert.equal(status, 0, stdout);
  const files = stdout.split(/\r?\n/).map((path) => relative(root, path).split(sep).join("/"));
  return folders.flatMap(scripts).filter((path) => !files.includes(path));
}

test("every app that was checked still is", () => {
  const { include } = JSON.parse(read("tsconfig.apps.json"));
  const listed = include.flatMap((path) => /^apps\/([^/]+)$/.exec(path)?.[1] ?? []);
  const apps = listed.filter((name) => name !== "types");
  const gone = kept.filter((name) => !apps.includes(name));
  assert.deepEqual(gone, [], "tsconfig.apps.json no longer checks these apps: the list only grows");
  const added = apps.filter((name) => !kept.includes(name));
  assert.deepEqual(added, [], "add these apps to scripts/checked-apps.json too");
});

test("every example that has scripts is checked", () => {
  assert.notEqual(scripts("examples").length, 0);
  assert.deepEqual(unchecked("examples"), []);
});

test("a checked app's scripts are all checked", () => {
  const folders = kept.map((name) => `apps/${name}`);
  for (const folder of folders) assert.notEqual(scripts(folder).length, 0, folder);
  assert.deepEqual(unchecked(...folders), []);
});

test("no script turns its check off", () => {
  for (const path of ["examples", ...kept.map((name) => `apps/${name}`)].flatMap(scripts)) {
    const text = read(path);
    assert.doesNotMatch(text, /@ts-(nocheck|ignore)/, path);
    for (const [line, reason] of text.matchAll(/@ts-expect-error(.*)/g))
      assert.match(reason, /\w\s+\w/, `${path}: say why after ${line}`);
  }
});

test("a wrong call of the bridge fails the check", (t) => {
  // In a folder git ignores, inside the repository: tsc finds the packages' types from there.
  mkdirSync(join(root, "test-results"), { recursive: true });
  const copy = mkdtempSync(join(root, "test-results/checked-apps-"));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  cpSync(join(root, "examples/app-hello-ui/ui"), copy, { recursive: true });
  const config = { extends: "../../tsconfig.apps.json", include: ["."] };
  writeFileSync(join(copy, "tsconfig.json"), JSON.stringify(config));

  const script = join(copy, "app.js");
  const right = readFileSync(script, "utf8");
  const call = 'bridge.call("perm.query", {})';
  const line = right.split("\n").findIndex((text) => text.includes(call)) + 1;
  assert.notEqual(line, 0, `examples/app-hello-ui calls ${call}`);
  const clean = tsc("-p", copy);
  assert.equal(clean.status, 0, clean.stdout);

  for (const wrong of [
    'bridge.call("perm.ask", {})',
    'bridge.call("perm.query", { permission: 1 })',
  ]) {
    writeFileSync(script, right.replace(call, wrong));
    const { status, stdout } = tsc("-p", copy);
    assert.notEqual(status, 0, `tsc took ${wrong}`);
    assert.match(stdout, new RegExp(`app\\.js\\(${line},\\d+\\): error`), wrong);
  }
});

test("just check runs it", () => {
  const [, recipe] = /^check:\n((?: {4}.*\n)+)/m.exec(read("justfile")) ?? [];
  assert.match(recipe ?? "", /^ {4}pnpm exec tsc -p tsconfig\.apps\.json$/m);
});
