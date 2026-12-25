import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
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
import { verify } from "./release-apps.mjs";
import { collect } from "./release-collect.mjs";
import { checkNames } from "./release-manifest.mjs";

/** A bundle folder as Tauri leaves it: `files` by folder. */
function bundle(files) {
  const root = mkdtempSync(join(tmpdir(), "release-collect-"));
  for (const [folder, names] of Object.entries(files)) {
    mkdirSync(join(root, folder), { recursive: true });
    for (const name of names) writeFileSync(join(root, folder, name), `${folder}/${name}`);
  }
  return root;
}

const made = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A git repository with three apps under apps/, committed as the team; the list of all three. */
function appsRepo() {
  const root = mkdtempSync(join(tmpdir(), "release-collect-apps-"));
  made.push(root);
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=endue-team", "-c", "user.email=team@endue.ai", ...args], {
      cwd: root,
      env,
    });
  git("init", "-q", "-b", "main");
  const list = [];
  for (const [folder, installer] of [
    ["one", false],
    ["two", true],
    ["three", false],
  ]) {
    const id = `endue.${folder}`;
    const manifest = { id, name: folder, version: "0.1.0", kind: "ui", entry: "ui/index.html" };
    mkdirSync(join(root, "apps", folder, "ui"), { recursive: true });
    writeFileSync(join(root, "apps", folder, "app.json"), JSON.stringify(manifest));
    writeFileSync(join(root, "apps", folder, "ui/index.html"), `<p>${folder}</p>\n`);
    list.push({ id, folder, groups: folder === "one" ? ["dev-tools"] : [], installer });
  }
  git("add", "-A");
  git("commit", "-q", "--no-gpg-sign", "-m", "apps");
  return { root, list, carryFrom: "0.5.0-pre.1" };
}

const BUNDLE = /^endue\.(one|three)-[0-9a-f]{64}\.desk-app$/u;

/** A list with every app still in the installer: the packages alone, apart from the checkout's list. */
const IN_THE_INSTALLER = { list: [] };

describe("release-collect", () => {
  it("renames a macOS build's updater archive, its signature and the disk image", () => {
    const root = bundle({
      macos: ["endue Desk.app.tar.gz", "endue Desk.app.tar.gz.sig"],
      dmg: ["endue Desk_0.2.0_aarch64.dmg"],
    });
    const out = join(root, "dist");
    const names = collect({ bundle: root, version: "0.2.0", target: "darwin-aarch64", out });
    assert.deepEqual(names, [
      "endue-desk_0.2.0_darwin-aarch64.app.tar.gz",
      "endue-desk_0.2.0_darwin-aarch64.app.tar.gz.sig",
      "endue-desk_0.2.0_darwin-aarch64.dmg",
    ]);
    assert.deepEqual(readdirSync(out).sort(), [...names].sort());
    const signature = readFileSync(
      join(out, "endue-desk_0.2.0_darwin-aarch64.app.tar.gz.sig"),
      "utf8",
    );
    assert.equal(signature, "macos/endue Desk.app.tar.gz.sig");
  });

  it("takes the disk image alone, without a signature, when asked for installers", () => {
    const root = bundle({
      macos: ["endue Desk.app.tar.gz"],
      dmg: ["endue Desk_0.2.0_aarch64.dmg"],
    });
    const out = join(root, "dist");
    const names = collect({
      bundle: root,
      version: "0.2.0",
      target: "darwin-aarch64",
      out,
      shell: "cef",
      installers: true,
    });
    assert.deepEqual(names, ["endue-desk_0.2.0_darwin-aarch64.dmg"]);
    assert.deepEqual(readdirSync(out), names);
    assert.throws(
      () =>
        collect({ bundle: root, version: "0.2.0", target: "darwin-aarch64", out, shell: "cef" }),
      /no signature beside/u,
      "an updater archive still needs its signature",
    );
    assert.throws(
      () =>
        collect({
          bundle: root,
          version: "0.2.0",
          target: "linux-x86_64",
          out,
          shell: "cef",
          installers: true,
        }),
      /no first-install image/u,
    );
  });

  it("takes the NSIS installer on Windows and the AppImage, deb and rpm on Linux", () => {
    const windows = bundle({
      nsis: ["endue Desk_0.2.0_x64-setup.exe", "endue Desk_0.2.0_x64-setup.exe.sig"],
    });
    const out = join(windows, "dist");
    assert.deepEqual(
      collect({ bundle: windows, version: "0.2.0", target: "windows-x86_64", out }),
      [
        "endue-desk_0.2.0_windows-x86_64-setup.exe",
        "endue-desk_0.2.0_windows-x86_64-setup.exe.sig",
      ],
    );
    const linux = bundle({
      appimage: ["endue Desk_0.2.0_amd64.AppImage", "endue Desk_0.2.0_amd64.AppImage.sig"],
      deb: ["endue Desk_0.2.0_amd64.deb", "endue Desk_0.2.0_amd64.deb.sig"],
      rpm: ["endue Desk-0.2.0-1.x86_64.rpm", "endue Desk-0.2.0-1.x86_64.rpm.sig"],
    });
    const names = collect({
      bundle: linux,
      version: "0.2.0",
      target: "linux-x86_64",
      out: join(linux, "dist"),
    });
    assert.equal(names.length, 6);
    assert.ok(names.includes("endue-desk_0.2.0_linux-x86_64.rpm.sig"));
  });

  it("fails with the name of a missing artifact or signature", () => {
    const unsigned = bundle({ nsis: ["endue Desk_0.2.0_x64-setup.exe"] });
    assert.throws(
      () =>
        collect({
          bundle: unsigned,
          version: "0.2.0",
          target: "windows-x86_64",
          out: join(unsigned, "d"),
        }),
      /no signature beside .*setup\.exe/u,
    );
    const empty = bundle({ macos: [] });
    assert.throws(
      () =>
        collect({
          bundle: empty,
          version: "0.2.0",
          target: "darwin-x86_64",
          out: join(empty, "d"),
        }),
      /expected one \.app\.tar\.gz/u,
    );
    assert.throws(
      () => collect({ bundle: empty, version: "0.2.0", target: "darwin-universal", out: "d" }),
      /unknown target/u,
    );
  });

  it("a_pre_release_carries_no_rpm_whose_version_takes_no_hyphen", () => {
    const linux = bundle({
      appimage: [
        "endue Desk_0.2.1-pre.48_amd64.AppImage",
        "endue Desk_0.2.1-pre.48_amd64.AppImage.sig",
      ],
      deb: ["endue Desk_0.2.1-pre.48_amd64.deb", "endue Desk_0.2.1-pre.48_amd64.deb.sig"],
    });
    const names = collect({
      bundle: linux,
      version: "0.2.1-pre.48",
      target: "linux-x86_64",
      out: join(linux, "dist"),
    });
    assert.deepEqual(names, [
      "endue-desk_0.2.1-pre.48_linux-x86_64.AppImage",
      "endue-desk_0.2.1-pre.48_linux-x86_64.AppImage.sig",
      "endue-desk_0.2.1-pre.48_linux-x86_64.deb",
      "endue-desk_0.2.1-pre.48_linux-x86_64.deb.sig",
    ]);
    const release = bundle({ appimage: [], deb: [] });
    assert.throws(
      () =>
        collect({
          bundle: release,
          version: "0.2.0",
          target: "linux-x86_64",
          out: join(release, "d"),
        }),
      /expected one \.AppImage/u,
    );
  });

  it("the_cef_desk_adds_an_msi_beside_nsis_and_ships_no_rpm", () => {
    const windows = bundle({
      nsis: ["endue_0.5.0_x64-setup.exe", "endue_0.5.0_x64-setup.exe.sig"],
      msi: ["endue_0.5.0_x64_en-US.msi", "endue_0.5.0_x64_en-US.msi.sig"],
    });
    assert.deepEqual(
      collect({
        bundle: windows,
        version: "0.5.0",
        target: "windows-x86_64",
        out: join(windows, "dist"),
        shell: "cef",
        apps: IN_THE_INSTALLER,
      }),
      [
        "endue_0.5.0_windows-x86_64-setup.exe",
        "endue_0.5.0_windows-x86_64-setup.exe.sig",
        "endue_0.5.0_windows-x86_64.msi",
        "endue_0.5.0_windows-x86_64.msi.sig",
      ],
      "an MSI install updates through the MSI, so it carries the updater signature (#47)",
    );
    assert.throws(
      () =>
        collect({
          bundle: bundle({ nsis: ["a-setup.exe", "a-setup.exe.sig"] }),
          version: "0.5.0",
          target: "windows-x86_64",
          out: join(windows, "d"),
          shell: "cef",
        }),
      /expected one \.msi/u,
    );
    const linux = bundle({
      appimage: ["endue_0.5.0_x86_64.AppImage", "endue_0.5.0_x86_64.AppImage.sig"],
      deb: ["endue_0.5.0_amd64.deb", "endue_0.5.0_amd64.deb.sig"],
    });
    const names = collect({
      bundle: linux,
      version: "0.5.0",
      target: "linux-x86_64",
      out: join(linux, "dist"),
      shell: "cef",
      apps: IN_THE_INSTALLER,
    });
    assert.equal(names.length, 4, "a final of the CEF desk has no .rpm: cargo-packager makes none");
    assert.throws(
      () =>
        collect({
          bundle: linux,
          version: "0.5.0",
          target: "linux-x86_64",
          out: "d",
          shell: "electron",
        }),
      /unknown shell/u,
    );
  });

  it("collects the official bundles beside a CEF target's packages", () => {
    const apps = appsRepo();
    const windows = bundle({
      nsis: ["endue_0.5.0_x64-setup.exe", "endue_0.5.0_x64-setup.exe.sig"],
      msi: ["endue_0.5.0_x64_en-US.msi", "endue_0.5.0_x64_en-US.msi.sig"],
    });
    const at = { bundle: windows, version: "0.5.0", target: "windows-x86_64", apps };
    const out = join(windows, "dist");
    const names = collect({ ...at, out, shell: "cef" });
    assert.deepEqual(names.slice(0, 4), [
      "endue_0.5.0_windows-x86_64-setup.exe",
      "endue_0.5.0_windows-x86_64-setup.exe.sig",
      "endue_0.5.0_windows-x86_64.msi",
      "endue_0.5.0_windows-x86_64.msi.sig",
    ]);
    const baked = names.slice(4);
    assert.equal(baked.filter((name) => BUNDLE.test(name)).length, 2, "one and three left");
    assert.ok(baked.includes("official-apps.json"));
    assert.equal(baked.length, 3);
    assert.deepEqual(readdirSync(out).sort(), [...names].sort());
    assert.deepEqual(verify(out), ["endue.one", "endue.three"]);
    checkNames(readdirSync(out), "0.5.0");
    const list = JSON.parse(readFileSync(join(out, "official-apps.json"), "utf8")).apps;
    assert.deepEqual(Object.keys(list), ["endue.one", "endue.three"]);
    assert.deepEqual(list["endue.one"].groups, ["dev-tools"]);

    const mac = bundle({ macos: ["endue.app.tar.gz"], dmg: ["endue_0.5.0_aarch64.dmg"] });
    const images = collect({
      ...at,
      bundle: mac,
      target: "darwin-aarch64",
      out: join(mac, "images"),
      shell: "cef",
      installers: true,
    });
    assert.deepEqual(images, ["endue_0.5.0_darwin-aarch64.dmg"], "an installers-only build");
    const tauri = collect({ ...at, out: join(windows, "tauri"), shell: "tauri" });
    assert.deepEqual(readdirSync(join(windows, "tauri")).sort(), [...tauri].sort());
    assert.ok(!tauri.some((name) => name.endsWith(".desk-app") || name.endsWith(".json")), "Tauri");
  });

  it("two targets from one commit leave one copy of each bundle", () => {
    const apps = appsRepo();
    const mac = bundle({
      macos: ["endue.app.tar.gz", "endue.app.tar.gz.sig"],
      dmg: ["endue_0.5.0_aarch64.dmg"],
    });
    const linux = bundle({
      appimage: ["endue_0.5.0_x86_64.AppImage", "endue_0.5.0_x86_64.AppImage.sig"],
      deb: ["endue_0.5.0_amd64.deb", "endue_0.5.0_amd64.deb.sig"],
    });
    const common = { version: "0.5.0", shell: "cef", apps };
    const a = collect({ ...common, bundle: mac, target: "darwin-aarch64", out: join(mac, "d") });
    const b = collect({ ...common, bundle: linux, target: "linux-x86_64", out: join(linux, "d") });
    const shared = a.filter((name) => b.includes(name));
    assert.equal(shared.length, 3, "two bundles and the list, under the same names");
    // What download-artifact's merge-multiple does: one folder, a later file over an earlier one.
    const merged = mkdtempSync(join(tmpdir(), "release-collect-merged-"));
    made.push(merged);
    for (const [from, names] of [
      [join(mac, "d"), a],
      [join(linux, "d"), b],
    ]) {
      for (const name of names) copyFileSync(join(from, name), join(merged, name));
    }
    for (const name of shared) {
      const left = readFileSync(join(mac, "d", name));
      assert.ok(left.equals(readFileSync(join(linux, "d", name))), `${name} differs`);
    }
    assert.equal(readdirSync(merged).filter((name) => name.endsWith(".desk-app")).length, 2);
    assert.deepEqual(verify(merged), ["endue.one", "endue.three"]);
    checkNames(readdirSync(merged), "0.5.0");
  });
});
