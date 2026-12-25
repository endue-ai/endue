// Exercise the installer against real, signed miniature bundles in a disposable Applications folder.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { PACKAGER } from "./config.mjs";

const mac = { skip: process.platform !== "darwin" };

/** A minimal app bundle with `id`, and with the packaged CLI folder when `cli` is set. */
function bundle(dir, id, cli = false) {
  const contents = join(dir, "Contents");
  mkdirSync(join(contents, "MacOS"), { recursive: true });
  execFileSync("cp", ["/usr/bin/true", join(contents, "MacOS/endue-desk")]);
  writeFileSync(
    join(contents, "Info.plist"),
    `<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleExecutable</key><string>endue-desk</string></dict></plist>`,
  );
  if (!cli) return;
  const folder = join(contents, "Resources/cli");
  mkdirSync(folder, { recursive: true });
  for (const name of ["endue", "desk"]) {
    copyFileSync("/usr/bin/true", join(folder, name));
    execFileSync("codesign", ["--force", "-s", "-", join(folder, name)]);
  }
  copyFileSync(join(PACKAGER, "cli/activate"), join(folder, "activate"));
}

/** The disk image's app with its installer, ad-hoc signed, in `root`. */
function image(root, cli = false) {
  const source = join(root, "endue.app");
  bundle(source, "ai.endue.desktop", cli);
  const resources = join(source, "Contents/Resources");
  mkdirSync(resources, { recursive: true });
  const helper = join(resources, "install-endue");
  execFileSync("xcrun", [
    "clang",
    "-fobjc-arc",
    "-framework",
    "Foundation",
    "-framework",
    "Security",
    join(PACKAGER, "macos/install.m"),
    "-o",
    helper,
  ]);
  execFileSync("codesign", ["--force", "-s", "-", helper]);
  execFileSync("codesign", ["--force", "-s", "-", source]);
  return { source, helper };
}

it("installs once, updates a user-renamed Desk, and leaves a foreign endue.app alone", mac, () => {
  const root = mkdtempSync(join(tmpdir(), "endue-install-"));
  try {
    const apps = join(root, "Applications");
    mkdirSync(apps);
    const { helper } = image(root);
    const run = (...args) =>
      spawnSync(helper, ["--apps-dir", apps, "--no-cli", ...args], { encoding: "utf8" });
    const ok = (...args) => {
      const result = run(...args);
      assert.equal(result.status, 0, result.stderr);
    };
    ok();
    const canonical = join(apps, "endue.app");
    assert.ok(existsSync(join(canonical, "Contents/MacOS/endue-desk")));
    const mine = join(apps, "Studio.app");
    renameSync(canonical, mine);
    bundle(canonical, "org.example.unrelated");
    const foreign = join(canonical, "Contents/Info.plist");
    const original = readFileSync(foreign);
    ok();
    ok();
    assert.deepEqual(readFileSync(foreign), original);
    assert.deepEqual(readdirSync(apps).sort(), ["Studio.app", "endue.app"]);
    assert.notEqual(run("--to", canonical).status, 0);
    rmSync(mine, { recursive: true });
    assert.notEqual(run().status, 0);
    ok("--to", mine);
    assert.deepEqual(readFileSync(foreign), original);
    assert.equal(execFileSync("codesign", ["--verify", "--deep", "--strict", mine]).length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("puts the installed app's command on PATH, or installs only the command", mac, () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "endue-install-cli-")));
  try {
    const apps = join(root, "Applications");
    const home = join(root, "home");
    mkdirSync(apps);
    mkdirSync(home);
    const { helper } = image(root, true);
    const env = { HOME: home, SHELL: "/bin/zsh", PATH: "/usr/bin:/bin" };
    const run = (...args) => spawnSync(helper, args, { encoding: "utf8", env });
    const bin = join(home, ".local/bin");
    const target = (name) => realpathSync(join(bin, name));

    const app = run("--apps-dir", apps);
    assert.equal(app.status, 0, app.stderr);
    const installed = join(apps, "endue.app/Contents/Resources/cli");
    for (const name of ["endue", "desk"]) assert.equal(target(name), join(installed, name));
    const zshenv = readFileSync(join(home, ".zshenv"), "utf8");
    assert.match(zshenv, /export PATH="\$HOME\/\.local\/bin:\$PATH"/u);

    // Only the command: a copy outside the app that the links follow from now on.
    const only = run("--cli-only");
    assert.equal(only.status, 0, only.stderr);
    const copy = join(home, ".local/share/endue/cli/bin");
    for (const name of ["endue", "desk"]) assert.equal(target(name), join(copy, name));
    assert.equal(spawnSync(join(bin, "endue")).status, 0);
    assert.equal(readFileSync(join(home, ".zshenv"), "utf8"), zshenv);
    assert.equal(run("--cli-only").status, 0);

    // The app alone leaves the links as they are; a folder of something else is never replaced.
    assert.equal(run("--apps-dir", apps, "--no-cli").status, 0);
    assert.equal(target("endue"), join(copy, "endue"));
    const other = join(root, "other");
    mkdirSync(other);
    writeFileSync(join(other, "notes.txt"), "keep");
    assert.notEqual(run("--cli-only", "--cli-dir", other).status, 0);
    assert.equal(readFileSync(join(other, "notes.txt"), "utf8"), "keep");
    assert.notEqual(run("--cli-only", "--no-cli").status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
