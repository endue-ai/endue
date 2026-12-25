// The CEF desk's cargo-packager config per OS (#46): the helper apps CEF needs on macOS, CEF's files
// beside the executable on Windows and Linux, nothing that would make cargo-packager sign, the
// bundle layout scripts/release-collect.mjs reads, and the built-in apps every package carries (#47).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { readPin } from "./cef-fetch.mjs";
import "./cef-package/macos-install.test.mjs";
import "./cef-package/macos-plists.test.mjs";
import {
  appFiles,
  bundleFolder,
  helperApps,
  helperPlist,
  numericVersion,
  packagerConfig,
} from "./cef-package/config.mjs";
import { nsisIdentity, wixIdentity } from "./cef-package/windows.mjs";
import { archiveMacApp, pickFormats, stageApps } from "./cef-package.mjs";
import { cmakeConfigure, hearingLicences, WHISPER } from "./eris-hearing/build.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const PACKAGER = join(ROOT, "desktop/desk/shell/packager");
const base = JSON.parse(readFileSync(join(PACKAGER, "packager.json"), "utf8"));
const pin = readPin();
const paths = { binaries: "/b", out: "/o/raw", stage: "/o/stage", cef: "/cef", dist: "/dist" };
const render = (target, extra = {}) =>
  packagerConfig({ base, pin, target, version: "0.5.0-rc.3", paths, ...extra });
const targets = (config) => Object.fromEntries(config.resources.map((r) => [r.target, r.src]));

describe("cef-package", () => {
  it("lays out the CEF framework and the five helper apps CEF looks for on macOS", () => {
    const config = render("aarch64-apple-darwin");
    assert.deepEqual(config.formats, ["app", "dmg"]);
    assert.equal(config.productName, "endue");
    assert.deepEqual(config.binaries, [{ path: "endue-desk", main: true }]);
    assert.deepEqual(config.macos.frameworks, [
      "/cef/Chromium Embedded Framework.framework",
      "/o/stage/helpers/endue-desk Helper.app",
      "/o/stage/helpers/endue-desk Helper (Alerts).app",
      "/o/stage/helpers/endue-desk Helper (GPU).app",
      "/o/stage/helpers/endue-desk Helper (App).app",
      "/o/stage/helpers/endue-desk Helper (Renderer).app",
    ]);
    const ids = helperApps("ai.endue.desktop").map((h) => h.identifier);
    assert.equal(new Set(ids).size, 5, "every helper has an identifier of its own");
    assert.ok(ids.includes("ai.endue.desktop.helper.renderer"));
    assert.equal(targets(config).shell, "/dist", "the shell's files in Contents/Resources/shell");
    assert.equal(
      targets(config)["licenses/CEF-LICENSE.txt"],
      "/cef/LICENSE.txt",
      "CEF's BSD licence ships",
    );
  });

  it("omits the build account from macOS updater archive headers", {
    skip: process.platform !== "darwin",
  }, (t) => {
    const root = mkdtempSync(join(tmpdir(), "endue-updater-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const app = join(root, "endue.app");
    mkdirSync(app);
    const payload = join(app, "payload");
    writeFileSync(payload, "fixture");
    chmodSync(payload, 0o755);
    symlinkSync("payload", join(app, "link"));
    archiveMacApp(app);
    execFileSync("python3", [
      "-c",
      `
import sys, tarfile
with tarfile.open(sys.argv[1]) as archive:
    assert all(not m.uname and not m.gname and m.uid == m.gid == 0 for m in archive)
    assert archive.extractfile("endue.app/payload").read() == b"fixture"
    assert archive.getmember("endue.app/payload").mode == 0o755
    link = archive.getmember("endue.app/link")
    assert link.issym() and link.linkname == "payload"
`,
      `${app}.tar.gz`,
    ]);
  });

  it("requires macOS 13 for the app and its CEF helpers on both Mac architectures", () => {
    const template = readFileSync(join(PACKAGER, "macos/helper.plist"), "utf8");
    for (const target of ["aarch64-apple-darwin", "x86_64-apple-darwin"]) {
      const config = render(target);
      const minimum = config.macos.minimumSystemVersion;
      assert.equal(minimum, "13.0", target);
      for (const helper of helperApps(config.identifier)) {
        const plist = helperPlist(template, { ...helper, version: config.version, minimum });
        assert.match(plist, /<key>LSMinimumSystemVersion<\/key>\s*<string>13\.0<\/string>/u);
      }
    }
  });

  it("never lets cargo-packager sign or show a licence, and passes only fields it knows", () => {
    for (const target of [
      "aarch64-apple-darwin",
      "x86_64-pc-windows-msvc",
      "x86_64-unknown-linux-gnu",
    ]) {
      const config = render(target);
      assert.equal(config.$comment, undefined, `${target}: cargo-packager refuses unknown fields`);
      assert.equal(
        config.macos?.signingIdentity,
        undefined,
        "cef-sign-macos.sh signs, one helper at a time",
      );
      assert.equal(config.macos?.entitlements, undefined);
      assert.equal(
        config.licenseFile,
        undefined,
        "no licence to accept in the .dmg or the installers",
      );
      assert.equal(config.windows?.signCommand, undefined, "no Windows signing without a command");
      assert.equal(config.name, "desk-shell");
      for (const icon of config.icons) assert.ok(icon.startsWith(ROOT), icon);
    }
  });

  it("puts CEF's files beside the executable on Windows and signs through the given command", () => {
    const config = render("x86_64-pc-windows-msvc", { signCommand: "signer sign %1" });
    assert.deepEqual(config.formats, ["nsis", "wix"]);
    assert.equal(config.binariesDir, "/b");
    const t = targets(config);
    for (const name of [
      "libcef.dll",
      "chrome_elf.dll",
      "icudtl.dat",
      "resources.pak",
      "v8_context_snapshot.bin",
      "locales",
    ]) {
      assert.equal(t[name], `/o/stage/cef/${name}`, name);
    }
    assert.equal(t.shell, "/dist", "the shell beside the exe, where paths::dist looks");
    assert.equal(config.windows.signCommand, "signer sign %1");
    assert.equal(
      config.nsis.installMode,
      "currentUser",
      "NSIS installs and updates per user (ADR 0054)",
    );
  });

  it("registers endue:// and Open with entries in both Windows installers, never a default (#310)", () => {
    const config = render("x86_64-pc-windows-msvc");
    assert.match(config.nsis.preinstallSection, /^Section DeskRegistrations\n/u);
    assert.match(config.nsis.preinstallSection, /OpenWithProgids" "ai\.endue\.desktop\.file" ""/u);
    assert.ok(config.wix.fragmentPaths[0].endsWith("windows/registrations.wxs"));
    assert.deepEqual(config.wix.componentGroupRefs, ["DeskRegistrations"]);
    assert.equal(config.fileAssociations, undefined, "cargo-packager's would take the defaults");
    const mac = render("aarch64-apple-darwin");
    assert.equal(mac.nsis?.preinstallSection, undefined);
  });

  it("puts the executable beside libcef.so in /usr/lib on Linux, with a launcher on PATH", () => {
    const config = render("x86_64-unknown-linux-gnu");
    assert.deepEqual(config.formats, ["deb", "appimage"]);
    assert.equal(config.binariesDir, "/o/stage/bin", "the launcher is what lands in /usr/bin");
    const t = targets(config);
    assert.deepEqual(config.binaries, [{ path: "endue-desk", main: true }], "/usr/bin/endue-desk");
    assert.equal(t["endue-desk"], "/b/endue-desk", "the real executable is a resource");
    for (const name of ["libcef.so", "chrome-sandbox", "libvulkan.so.1", "locales"]) {
      assert.equal(t[name], `/o/stage/cef/${name}`, name);
    }
    assert.equal(
      config.deb.packageName,
      "endue-desk",
      "the same package as the Tauri desk, so apt upgrades it",
    );
    assert.ok(
      config.appimage.excludedLibs.includes("libcef.so"),
      "linuxdeploy does not copy libcef.so twice",
    );
    const launcher = readFileSync(join(PACKAGER, "linux/launcher.sh"), "utf8");
    assert.match(launcher, /exec "\$here\/\.\.\/lib\/endue-desk\/endue-desk" "\$@"/u);
    assert.equal(
      config.deb.files,
      undefined,
      "the launcher is /usr/bin/endue-desk itself, where a Tauri desk restarts after this .deb went in (#47)",
    );
  });

  it("puts eris-hearing beside the executable and lists its licence on Windows and Linux", () => {
    // The names desk-sys's recogniser looks for beside the desk's executable (ADR 0492).
    const local = readFileSync(join(ROOT, "crates/desk-sys/src/speech/local.rs"), "utf8");
    assert.match(local, /"eris-hearing\.exe"\n\} else \{\n {4}"eris-hearing"/u);
    const win = targets(render("x86_64-pc-windows-msvc"));
    assert.equal(win["eris-hearing.exe"], "/o/stage/eris-hearing.exe", "beside endue-desk.exe");
    assert.equal(win["licenses/eris-hearing.txt"], "/o/stage/eris-hearing-licenses.txt");
    const linux = targets(render("x86_64-unknown-linux-gnu"));
    assert.equal(linux["endue-desk"], "/b/endue-desk");
    assert.equal(linux["eris-hearing"], "/o/stage/eris-hearing", "in /usr/lib/endue-desk with it");
    assert.equal(linux["licenses/eris-hearing.txt"], "/o/stage/eris-hearing-licenses.txt");
    const mac = Object.keys(targets(render("aarch64-apple-darwin")));
    assert.deepEqual(
      mac.filter((t) => t.includes("hearing")),
      [],
      "macOS hears with its own recogniser",
    );
  });

  it("builds eris-hearing from a pinned whisper.cpp release, static and for any x86-64 with AVX2", () => {
    assert.match(WHISPER.tag, /^v\d+\.\d+\.\d+$/u);
    assert.match(WHISPER.commit, /^[0-9a-f]{40}$/u);
    assert.equal(WHISPER.repository, "https://github.com/ggml-org/whisper.cpp");
    for (const os of ["windows", "linux"]) {
      const args = cmakeConfigure(os, "/src", "/build");
      assert.deepEqual(args.slice(0, 4), ["-S", "/src", "-B", "/build"]);
      for (const flag of [
        "-DBUILD_SHARED_LIBS=OFF",
        "-DGGML_NATIVE=OFF",
        "-DGGML_OPENMP=OFF",
        "-DWHISPER_BUILD_TESTS=OFF",
        "-DWHISPER_BUILD_SERVER=OFF",
        "-DWHISPER_SDL2=OFF",
        "-DWHISPER_CURL=OFF",
      ]) {
        assert.ok(args.includes(flag), `${os}: ${flag}`);
      }
      const msvc = args.includes("-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded");
      assert.equal(msvc, os === "windows", `${os}: no Visual C++ runtime DLL beside it`);
    }
    assert.throws(() => cmakeConfigure("macos", "/src", "/build"), /Windows and Linux/u);
    const files = {
      LICENSE: "MIT License\n\nCopyright (c) The ggml authors\n",
      "examples/miniaudio.h": "code /* not this */ code\n/*\nminiaudio: MIT No Attribution\n*/\n",
      "examples/stb_vorbis.c": "code\n/*\nstb_vorbis: MIT License\n*/\n",
    };
    const text = hearingLicences((file) => files[file]);
    assert.match(text, /^eris-hearing is whisper\.cpp's whisper-cli, v\d/u);
    for (const part of ["The ggml authors", "miniaudio: MIT No Attribution", "stb_vorbis: MIT"]) {
      assert.ok(text.includes(part), part);
    }
    assert.equal(text.includes("not this"), false, "only each header's licence");
  });

  it("shows endue while preserving the OS identities of an installed Desk", () => {
    for (const target of [
      "aarch64-apple-darwin",
      "x86_64-pc-windows-msvc",
      "x86_64-unknown-linux-gnu",
    ]) {
      const config = render(target);
      assert.equal(config.productName, "endue");
      assert.equal(config.identifier, "ai.endue.desktop");
      assert.equal(config.binaries[0].path, "endue-desk");
    }
    const win = render("x86_64-pc-windows-msvc");
    assert.equal(win.nsis.template, join(paths.stage, "installer.nsi"));
    assert.equal(win.wix.template, join(paths.stage, "main.wxs"));
    assert.equal(render("x86_64-unknown-linux-gnu").deb.packageName, "endue-desk");
    assert.equal(
      targets(render("aarch64-apple-darwin"))["install-endue"],
      join(paths.stage, "install-endue"),
    );
  });

  it("uses the same Windows install receipts after the name change and protects occupied shortcuts", () => {
    const nsis = nsisIdentity(
      [
        '!define UNINSTKEY "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${PRODUCTNAME}"',
        '!define MANUPRODUCTKEY "Software\\${MANUFACTURER}\\${PRODUCTNAME}"',
        '  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayName" "${PRODUCTNAME}"',
        '  StrCpy $INSTDIR "$LOCALAPPDATA\\${PRODUCTNAME}"',
        "  ; Uninstall previous WiX installation if exists.",
        "  wix_done:",
        '  CreateShortcut "$DESKTOP\\${PRODUCTNAME}.lnk" "$INSTDIR\\${MAINBINARYNAME}.exe"',
        '  ApplicationID::Set "$DESKTOP\\${PRODUCTNAME}.lnk" "${IDENTIFIER}"',
        "Section EarlyChecks",
      ].join("\n"),
    );
    assert.ok(nsis.includes('Uninstall\\endue Desk"'));
    assert.ok(nsis.includes('WriteRegStr SHCTX "${UNINSTKEY}" "DisplayName" "${PRODUCTNAME}"'));
    assert.ok(nsis.includes('$LOCALAPPDATA\\endue Desk"'));
    assert.ok(nsis.includes('MsiEnumRelatedProductsW(w "{6DF1A592-6BAD-590D-9FF0-F3C26EC6A138}"'));
    assert.ok(nsis.includes('IfFileExists "$DESKTOP\\${PRODUCTNAME}.lnk" endue_shortcut_done'));
    assert.ok(nsis.includes('ReadRegStr $4 SHCTX "${MANUPRODUCTKEY}" ""'));
    const wix = wixIdentity(
      '<Directory Id="INSTALLDIR" Name="{{product_name}}"/><Property Id="INSTALLDIR"><Shortcut Id="ApplicationDesktopShortcut"/>',
    );
    assert.ok(wix.includes('Id="INSTALLDIR" Name="endue Desk"'));
    assert.ok(wix.includes("NOT ENDUE_DESKTOP_LINK OR ENDUE_OWNS_DESKTOP_LINK"));
  });

  it("writes each helper's Info.plist with Apple's numeric version", () => {
    const template = readFileSync(join(PACKAGER, "macos/helper.plist"), "utf8");
    const [gpu] = helperApps("ai.endue.desktop").filter((h) => h.suffix === " (GPU)");
    const plist = helperPlist(template, { ...gpu, version: "0.5.0-pre.212", minimum: "12.0" });
    assert.match(
      plist,
      /<key>CFBundleExecutable<\/key>\s*<string>endue-desk Helper \(GPU\)<\/string>/u,
    );
    assert.match(
      plist,
      /<key>CFBundleIdentifier<\/key>\s*<string>ai\.endue\.desktop\.helper\.gpu<\/string>/u,
    );
    assert.match(plist, /<key>CFBundleVersion<\/key>\s*<string>0\.5\.0<\/string>/u);
    assert.match(
      plist,
      /<key>LSUIElement<\/key>\s*<string>1<\/string>/u,
      "helpers never show in the Dock",
    );
    assert.doesNotMatch(plist, /@[A-Z]+@/u);
    assert.equal(numericVersion("1.2.3+build.4"), "1.2.3");
    assert.throws(
      () => helperPlist("@NOPE@", { ...gpu, version: "1.0.0", minimum: "12.0" }),
      /unknown placeholder/u,
    );
  });

  it("carries the built-in apps beside the shell on every OS, without their tests (#47)", () => {
    for (const target of [
      "aarch64-apple-darwin",
      "x86_64-pc-windows-msvc",
      "x86_64-unknown-linux-gnu",
    ]) {
      assert.equal(targets(render(target)).apps, "/o/stage/apps", target);
    }
    const picked = appFiles([
      "apps/README.md",
      "apps/dock/app.json",
      "apps/dock/ui/main.js",
      "apps/dock/tests/dock.test.ts",
      "apps/draft/ui/main.js",
    ]);
    assert.deepEqual(picked, ["apps/dock/app.json", "apps/dock/ui/main.js"]);
  });

  it("stages the repository's built-in apps: the palette, the explorer and Eris among them", () => {
    const stage = mkdtempSync(join(tmpdir(), "cef-apps-"));
    try {
      assert.ok(stageApps(stage) > 100);
      for (const id of ["palette", "explorer", "eris"]) {
        assert.ok(existsSync(join(stage, "apps", id, "app.json")), id);
      }
      assert.equal(existsSync(join(stage, "apps/palette/tests")), false, "no tests ship");
      // The dock is the tests' fixture now, not the desk's (#276): it never ships.
      assert.equal(existsSync(join(stage, "apps/dock")), false, "no dock ships");
      assert.equal(existsSync(join(stage, "apps/terminal/node_modules")), false);
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  });

  it("makes some of a target's formats when asked, and refuses others", () => {
    assert.deepEqual(pickFormats(["app", "dmg"], "app"), ["app"]);
    assert.deepEqual(pickFormats(["deb", "appimage"], "appimage,deb"), ["deb", "appimage"]);
    assert.throws(() => pickFormats(["app", "dmg"], "nsis"), /some of app, dmg/u);
    assert.throws(() => pickFormats(["app", "dmg"], ","), /some of app, dmg/u);
  });

  it("files every output where release-collect looks for it", () => {
    assert.equal(bundleFolder("endue Desk.app.tar.gz"), "macos");
    assert.equal(bundleFolder("endue Desk_0.5.0_aarch64.dmg"), "dmg");
    assert.equal(bundleFolder("endue Desk_0.5.0_x64-setup.exe"), "nsis");
    assert.equal(bundleFolder("endue Desk_0.5.0_x64_en-US.msi"), "msi");
    assert.equal(bundleFolder("endue-desk_0.5.0_x86_64.AppImage"), "appimage");
    assert.equal(bundleFolder("endue-desk_0.5.0_amd64.deb"), "deb");
    assert.equal(
      bundleFolder("endue Desk.app"),
      undefined,
      "the .app itself ships inside the archive",
    );
  });

  it("a dry run prints the config for any target without CEF or a build", () => {
    const run = spawnSync(
      process.execPath,
      [
        join(ROOT, "scripts/cef-package.mjs"),
        "--target",
        "x86_64-pc-windows-msvc",
        "--version",
        "1.0.0",
        "--cef",
        "/nowhere",
        "--dry-run",
      ],
      { encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr);
    const config = JSON.parse(run.stdout);
    assert.equal(config.version, "1.0.0");
    assert.ok(config.resources.some((r) => r.target === "libcef.dll"));
  });
});
