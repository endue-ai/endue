import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { leavesAppsOut } from "./cef-package/apps.mjs";
import { appFiles, appFolders } from "./cef-package/config.mjs";
import { stageApps } from "./cef-package.mjs";
import { readList } from "./release-apps.mjs";
import { leftOut } from "./release-reach.mjs";

/** A release's version, whose own signed list offers the apps left out of its installer. */
const RELEASE = { version: "0.9.0" };

const made = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const temp = (prefix) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
};

const FOLDERS = ["astronomy", "docker", "palette"];

/** A git repository with three apps under apps/, each with tests/, committed as the team. */
function appsRepo() {
  const root = temp("cef-package-apps-");
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=endue-team", "-c", "user.email=team@endue.ai", ...args], {
      cwd: root,
      env,
    });
  git("init", "-q", "-b", "main");
  for (const folder of FOLDERS) {
    const manifest = { id: `endue.${folder}`, name: folder, version: "0.1.0", kind: "ui" };
    mkdirSync(join(root, "apps", folder, "ui"), { recursive: true });
    mkdirSync(join(root, "apps", folder, "tests"), { recursive: true });
    writeFileSync(join(root, "apps", folder, "app.json"), JSON.stringify(manifest));
    writeFileSync(join(root, "apps", folder, "ui/index.html"), `<p>${folder}</p>\n`);
    writeFileSync(join(root, "apps", folder, "tests/view.test.ts"), "// a test\n");
  }
  writeList(root, {});
  git("add", "-A");
  git("commit", "-q", "--no-gpg-sign", "-m", "apps");
  return root;
}

/** `root`'s scripts/release-apps.json: every app of FOLDERS, `left` marking some out, plus `top`. */
function writeList(root, { left = [], extra = [], ...top }) {
  const apps = [...FOLDERS, ...extra].map((folder) => ({
    id: `endue.${folder}`,
    folder,
    groups: [],
    ...(left.includes(folder) ? { installer: false } : {}),
  }));
  mkdirSync(join(root, "scripts"), { recursive: true });
  writeFileSync(join(root, "scripts/release-apps.json"), JSON.stringify({ ...top, apps }));
}

/** Every file under `dir`, relative to it, sorted. */
const filesUnder = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
    .sort();

describe("cef-package apps", () => {
  it("stages every app but those the list takes out of the installer, for a release", () => {
    const root = appsRepo();
    writeList(root, { left: ["astronomy"], carryFrom: "0.5.0-pre.1" });
    const stage = temp("cef-package-stage-");
    assert.equal(stageApps(stage, root, RELEASE), 4);
    assert.deepEqual(filesUnder(join(stage, "apps")), [
      "docker/app.json",
      "docker/ui/index.html",
      "palette/app.json",
      "palette/ui/index.html",
    ]);
    assert.equal(existsSync(join(stage, "apps/astronomy")), false, "nothing of the app left out");
  });

  it("stages every app, those the list takes out included, for a package that is no release", () => {
    const root = appsRepo();
    writeList(root, { left: ["astronomy"], carryFrom: "0.5.0-pre.1" });
    // The recipe's default, a version with build metadata, and no version at all: no release lists
    // the apps for such a package, so it must carry them.
    for (const version of ["0.0.0", "0.8.1+main.9a73879b", "0.9.0-rc.1+local", undefined]) {
      const stage = temp("cef-package-stage-");
      assert.equal(stageApps(stage, root, { version }), 6, String(version));
      assert.deepEqual(readdirSync(join(stage, "apps")).sort(), FOLDERS, String(version));
    }
    assert.equal(stageApps(temp("cef-package-stage-"), root), 6, "the safe side by default");
  });

  it("leaves apps out only under a version a release can have", () => {
    for (const version of ["0.9.0", "1.0.0", "0.9.0-rc.1", "0.9.0-pre.212", "0.10.0-canary.3"])
      assert.equal(leavesAppsOut(version), true, version);
    for (const version of [
      undefined,
      "",
      "0.0.0",
      "0.8.1+main.9a73879b",
      "0.9.0+build",
      "v0.9.0",
      "0.9",
      "latest",
      "0.9.0 ",
    ])
      assert.equal(leavesAppsOut(version), false, String(version));
  });

  it("stages every app while the list takes none out", () => {
    const root = appsRepo();
    const stage = temp("cef-package-stage-");
    assert.equal(stageApps(stage, root), 6);
    assert.deepEqual(readdirSync(join(stage, "apps")).sort(), FOLDERS);
    for (const folder of FOLDERS)
      assert.equal(existsSync(join(stage, "apps", folder, "tests")), false, `${folder}: no tests`);
  });

  it("appFiles leaves out the folders it is told to", () => {
    const tracked = [
      "apps/README.md",
      "apps/astronomy/app.json",
      "apps/astronomy/ui/index.html",
      "apps/astronomy/tests/sky.test.ts",
      "apps/docker/app.json",
      "apps/docker/ui/index.html",
      "apps/notes-only/readme.md",
    ];
    const today = [
      "apps/astronomy/app.json",
      "apps/astronomy/ui/index.html",
      "apps/docker/app.json",
      "apps/docker/ui/index.html",
    ];
    assert.deepEqual(appFiles(tracked), today);
    assert.deepEqual(appFiles(tracked, []), today);
    assert.deepEqual(appFiles(tracked, ["astronomy"]), [
      "apps/docker/app.json",
      "apps/docker/ui/index.html",
    ]);
  });

  it("refuses to leave an app out without carryFrom", () => {
    const root = appsRepo();
    writeList(root, { left: ["astronomy"] });
    const stage = temp("cef-package-stage-");
    assert.throws(
      () => stageApps(stage, root, RELEASE),
      /endue\.astronomy left the installer but carryFrom/u,
    );
    assert.equal(existsSync(join(stage, "apps")), false, "nothing staged");
  });

  it("refuses a listed folder git does not track", () => {
    const root = appsRepo();
    writeList(root, { left: ["astronomy", "comets"], extra: ["comets"], carryFrom: "0.5.0-pre.1" });
    for (const version of ["0.9.0", "0.0.0"]) {
      const stage = temp("cef-package-stage-");
      assert.throws(() => stageApps(stage, root, { version }), /apps\/comets/u, version);
      assert.equal(existsSync(join(stage, "apps")), false, "nothing staged");
    }
  });

  it("the repository's own release package leaves out the apps that left the installer, and only those", () => {
    const stage = temp("cef-package-stage-");
    assert.ok(stageApps(stage, undefined, RELEASE) > 100);
    const list = readList();
    const left = list.filter((app) => app.installer === false).map((app) => app.folder);
    assert.equal(left.length, 14, "fourteen of the first sixteen official apps (#1979)");
    for (const folder of left)
      assert.ok(!existsSync(join(stage, "apps", folder)), `apps/${folder} is a bundle now`);
    const kept = list.filter((app) => app.installer === true).map((app) => app.folder);
    for (const folder of [...kept, "palette", "eris"])
      assert.ok(existsSync(join(stage, "apps", folder, "app.json")), folder);
    // What the release leaves out is what the release guard reads as left out, id for id.
    const missing = [...trackedIds()].filter((id) => !stagedIds(stage).has(id)).sort();
    assert.deepEqual(missing, leftOut(list).sort());
  });

  it("the repository's own local package holds every app id, the fourteen included", () => {
    const stage = temp("cef-package-stage-");
    stageApps(stage, undefined, { version: "0.8.1+main.9a73879b" });
    const staged = stagedIds(stage);
    assert.deepEqual([...staged].sort(), [...trackedIds()].sort());
    // 0.8.1 installs 86; Fleet, one of them, is gone (ADR 0969).
    assert.ok(staged.size >= 85, `${staged.size} apps, as many as 0.8.1 installs or more`);
    for (const id of leftOut(readList())) assert.ok(staged.has(id), `${id} is in the package`);
  });
});

/** The ids of the apps git tracks under the repository's apps/. */
function trackedIds() {
  const listed = execFileSync("git", ["ls-files", "-z", "--", "apps"], { encoding: "utf8" });
  const folders = appFolders(listed.split("\0").filter(Boolean));
  return new Set(folders.map((folder) => idOf(join("apps", folder, "app.json"))));
}

/** The ids of the apps staged under `stage`/apps. */
function stagedIds(stage) {
  const folders = readdirSync(join(stage, "apps"));
  return new Set(folders.map((folder) => idOf(join(stage, "apps", folder, "app.json"))));
}

const idOf = (manifest) => JSON.parse(readFileSync(manifest, "utf8")).id;
