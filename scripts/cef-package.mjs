#!/usr/bin/env node
// Package the CEF desk for one target with cargo-packager (#46, ADR 0145), from binaries already built
// (`cargo build -p desk-shell --bins --release --target T` against the CEF that scripts/cef-fetch.mjs
// fetched) and the built shell (desktop/desk/dist):
// - macOS: `endue.app` with the CEF framework and the five helper apps in Contents/Frameworks,
//   signed inside out by scripts/cef-sign-macos.sh (ad-hoc without APPLE_SIGNING_IDENTITY) before the
//   .dmg is made, notarised and stapled when the Apple credentials are set; then the .app.tar.gz.
// - Windows: CEF's files beside endue-desk.exe, an NSIS installer and an MSI; every PE file
//   signed through DESK_WINDOWS_SIGN_COMMAND (cargo-packager's signCommand, `%1` the file) when set.
// - Linux: the executable and CEF's files in /usr/lib/endue-desk, a launcher in /usr/bin; a .deb
//   and an AppImage. libcef.so ships stripped.
// - Windows and Linux: Eris's hearing, `eris-hearing`, beside the executable, built from a pinned
//   whisper.cpp by scripts/eris-hearing/build.mjs (CMake and a C++ compiler on the runner).
// - Everywhere: licenses/, with the texts of every crate and npm package built in.
// Every package carries the built-in apps (git's apps/ without tests, less those the official list
// takes out of the installer: scripts/cef-package/apps.mjs) beside the shell (#47).
// Outputs land in <out>/bundle/{macos,dmg,nsis,msi,deb,appimage}/, the layout
// scripts/release-collect.mjs reads. `--dry-run` prints the config and touches nothing; `--formats`
// makes some of the target's formats only (`app`: the .app and .app.tar.gz without a disk image).
//   node scripts/cef-package.mjs --target T --version V [--out DIR] [--binaries DIR] [--cef CEF_PATH]
//     [--formats a,b] [--dry-run]
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { plan, readPin } from "./cef-fetch.mjs";
import { leavesAppsOut, stageApps } from "./cef-package/apps.mjs";
import {
  bundleFolder,
  HELPER,
  helperApps,
  helperPlist,
  MAIN,
  NOTICES,
  osOf,
  PACKAGER,
  packagerConfig,
  ROOT,
} from "./cef-package/config.mjs";
import { stageWindowsTemplates } from "./cef-package/windows.mjs";
import { buildHearing } from "./eris-hearing/build.mjs";
import { buildVoice } from "./eris-voice/build.mjs";

export { stageApps };

const SIGN_MACOS = join(ROOT, "scripts/cef-sign-macos.sh");

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.error) throw new Error(`${command}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${command} ${args[0] ?? ""} exited ${result.status}`);
}

/** Everything a run needs, from the arguments and the environment. */
export function resolveRun(args, env = process.env) {
  const value = (name) => {
    const at = args.indexOf(name);
    return at < 0 ? undefined : args[at + 1];
  };
  const target = value("--target");
  const version = value("--version");
  if (!target || !version)
    throw new Error("--target <rust triple> and --version <version> are needed");
  const pin = readPin();
  const cefPath = resolve(value("--cef") ?? env.CEF_PATH ?? join(homedir(), ".cache/desk/cef"));
  const out = resolve(value("--out") ?? join(ROOT, "target/packager", target));
  const crossBuilt = join(ROOT, "target", target, "release");
  const binaries = resolve(
    value("--binaries") ?? (existsSync(crossBuilt) ? crossBuilt : join(ROOT, "target/release")),
  );
  const paths = {
    binaries,
    out: join(out, "raw"),
    stage: join(out, "stage"),
    bundle: join(out, "bundle"),
    cef: plan(pin, target, cefPath).dir,
    dist: join(ROOT, "desktop/desk/dist"),
  };
  const os = osOf(target);
  const app = join(
    paths.out,
    `${JSON.parse(readFileSync(join(PACKAGER, "packager.json"), "utf8")).productName}.app`,
  );
  const signCommand = os === "windows" ? env.DESK_WINDOWS_SIGN_COMMAND || undefined : undefined;
  const base = JSON.parse(readFileSync(join(PACKAGER, "packager.json"), "utf8"));
  const config = packagerConfig({ base, pin, target, version, paths, signCommand });
  const formats = value("--formats");
  if (formats) config.formats = pickFormats(config.formats, formats);
  return {
    target,
    version,
    os,
    pin,
    paths,
    app,
    config,
    signCommand,
    dryRun: args.includes("--dry-run"),
  };
}

/**
 * `--formats a,b`: some of the target's formats only. macOS without `dmg` (an update rehearsal,
 * #47) makes the .app and its .app.tar.gz, and never mounts a disk image under /Volumes.
 */
export function pickFormats(all, asked) {
  const picked = asked.split(",").filter(Boolean);
  const unknown = picked.filter((format) => !all.includes(format));
  if (picked.length === 0 || unknown.length > 0) {
    throw new Error(`--formats takes some of ${all.join(", ")}, not ${asked}`);
  }
  return all.filter((format) => picked.includes(format));
}

function need(path, what) {
  if (!existsSync(path)) throw new Error(`${what} is missing: ${path}`);
}

/** The five helper apps, each a copy of the helper binary with its own Info.plist. */
function stageHelpers(r) {
  const template = readFileSync(join(PACKAGER, "macos/helper.plist"), "utf8");
  const minimum = r.config.macos.minimumSystemVersion;
  for (const helper of helperApps(r.config.identifier)) {
    const contents = join(r.paths.stage, "helpers", `${helper.name}.app`, "Contents");
    mkdirSync(join(contents, "MacOS"), { recursive: true });
    writeFileSync(
      join(contents, "Info.plist"),
      helperPlist(template, { ...helper, version: r.version, minimum }),
    );
    copyFileSync(join(r.paths.binaries, HELPER), join(contents, "MacOS", helper.name));
    chmodSync(join(contents, "MacOS", helper.name), 0o755);
  }
}

/** Is a PE file without an Authenticode signature (Microsoft's own DLLs keep theirs)? */
function unsignedPe(file) {
  const ps = spawnSync(
    "powershell",
    ["-NoProfile", "-Command", `(Get-AuthenticodeSignature -LiteralPath '${file}').Status`],
    {
      encoding: "utf8",
    },
  );
  return ps.status === 0 && ps.stdout.trim() === "NotSigned";
}

/** Sign `file` through DESK_WINDOWS_SIGN_COMMAND, when it is set and the file is not signed yet. */
function signPe(r, file) {
  if (!r.signCommand || !unsignedPe(file)) return;
  const [bin, ...rest] = r.signCommand.trim().split(" ");
  run(
    bin,
    rest.map((arg) => (arg === "%1" ? file : arg)),
  );
}

/** Copies of CEF's runtime files and notices for Windows and Linux, signed or stripped. */
function stageCef(r) {
  const into = join(r.paths.stage, "cef");
  mkdirSync(into, { recursive: true });
  for (const name of [...r.pin.runtime[r.os], ...r.pin.runtime.notices]) {
    const clean = name.replace(/\/$/u, "");
    need(join(r.paths.cef, clean), `CEF's ${clean}`);
    cpSync(join(r.paths.cef, clean), join(into, clean), { recursive: true });
  }
  if (r.os === "linux") {
    // libcef.so comes with its symbols (about 1.4 GB); Chromium's own packages strip them.
    run("strip", ["--strip-unneeded", join(into, "libcef.so")]);
    mkdirSync(join(r.paths.stage, "bin"), { recursive: true });
    const launcher = join(r.paths.stage, "bin", MAIN);
    copyFileSync(join(PACKAGER, "linux/launcher.sh"), launcher);
    chmodSync(launcher, 0o755);
  }
  if (r.os === "windows") {
    for (const name of readdirSync(into)) {
      if (/\.(dll|exe)$/iu.test(name)) signPe(r, join(into, name));
    }
  }
}

/** Sum of the file sizes under `path`. */
export function treeSize(path) {
  const stat = statSync(path);
  if (!stat.isDirectory()) return stat.size;
  return readdirSync(path).reduce((sum, name) => sum + treeSize(join(path, name)), 0);
}

/** Move cargo-packager's outputs (and the macOS .app.tar.gz) into <bundle>/<kind>/. */
function collectOutputs(r) {
  const moved = [];
  for (const name of readdirSync(r.paths.out)) {
    const folder = bundleFolder(name);
    if (!folder) continue;
    mkdirSync(join(r.paths.bundle, folder), { recursive: true });
    renameSync(join(r.paths.out, name), join(r.paths.bundle, folder, name));
    moved.push(join(r.paths.bundle, folder, name));
  }
  return moved;
}

/** Write the updater archive beside the sealed macOS app. */
export function archiveMacApp(app) {
  const name = basename(app);
  // macOS bsdtar drops account names with --numeric-owner. The bundle keeps modes and links.
  run(
    "/usr/bin/tar",
    ["--uid", "0", "--gid", "0", "--numeric-owner", "-czf", `${name}.tar.gz`, name],
    {
      cwd: dirname(app),
      env: { ...process.env, COPYFILE_DISABLE: "1" },
    },
  );
}

export function packageCef(r) {
  for (const [path, what] of [
    [r.paths.cef, `the pinned CEF (node scripts/cef-fetch.mjs --target ${r.target})`],
    [
      join(r.paths.binaries, r.os === "windows" ? `${MAIN}.exe` : MAIN),
      "the shell's release build",
    ],
    ...r.config.resources
      .filter(({ target }) => target.startsWith("cli/"))
      .map(({ src, target }) => [src, `packaged ${target}`]),
    [join(r.paths.dist, "index.html"), "the built shell (pnpm --filter @endue-ai/desk-app build)"],
  ]) {
    need(path, what);
  }
  for (const dir of [r.paths.out, r.paths.stage, r.paths.bundle])
    rmSync(dir, { recursive: true, force: true });
  mkdirSync(r.paths.stage, { recursive: true });
  stageApps(r.paths.stage, ROOT, { version: r.version });
  // Fails while a dependency's licence text is missing, so no package goes out without it.
  const notices = ["--target", r.target, "--out", join(r.paths.stage, NOTICES)];
  const python = r.os === "windows" ? "python" : "python3";
  run(python, ["-B", join(ROOT, "scripts/package-cli-licenses/app.py"), ...notices], { cwd: ROOT });
  console.log(
    leavesAppsOut(r.version)
      ? `cef-package: ${r.version} is a release's version: the apps its signed list offers stay out`
      : `cef-package: ${r.version} is no release's version: the package carries every app`,
  );
  if (r.os === "macos") {
    need(join(r.paths.binaries, HELPER), "the helper's release build");
    stageHelpers(r);
    buildVoice(r.paths.stage, r.target.startsWith("aarch64") ? "arm64" : "x86_64");
    run("xcrun", [
      "clang",
      "-arch",
      r.target.startsWith("aarch64") ? "arm64" : "x86_64",
      `-mmacosx-version-min=${r.config.macos.minimumSystemVersion}`,
      "-fobjc-arc",
      "-framework",
      "Foundation",
      "-framework",
      "Security",
      join(PACKAGER, "macos/install.m"),
      "-o",
      join(r.paths.stage, "install-endue"),
    ]);
  } else {
    stageCef(r);
    const hearing = buildHearing(r.paths.stage, r.os);
    if (r.os === "windows") {
      signPe(r, hearing);
      stageWindowsTemplates(r.paths.stage);
    }
  }
  const configFile = join(r.paths.stage, "packager.json");
  // Build the signed app first. Our disk image puts its collision-aware installer beside it.
  const config = r.os === "macos" ? { ...r.config, formats: ["app"] } : r.config;
  writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
  const packager = process.env.CARGO_PACKAGER
    ? [process.env.CARGO_PACKAGER, []]
    : ["cargo", ["packager"]];
  run(packager[0], [...packager[1], "--config", configFile, "-v"], { cwd: ROOT });
  if (r.os === "macos") {
    run("bash", [SIGN_MACOS, "app", r.app]);
    if (r.config.formats.includes("dmg")) {
      const image = join(r.paths.stage, "image");
      mkdirSync(image);
      run("ditto", [r.app, join(image, basename(r.app))]);
      copyFileSync(
        join(PACKAGER, "macos/Install-endue.command"),
        join(image, "Install endue.command"),
      );
      chmodSync(join(image, "Install endue.command"), 0o755);
      const arch = r.target.startsWith("aarch64") ? "aarch64" : "x64";
      const dmg = join(r.paths.out, `endue_${r.version}_${arch}.dmg`);
      run("hdiutil", [
        "create",
        "-quiet",
        "-fs",
        "HFS+",
        "-format",
        "UDZO",
        "-volname",
        "endue",
        "-srcfolder",
        image,
        dmg,
      ]);
      run("bash", [SIGN_MACOS, "dmg", dmg]);
    }
    archiveMacApp(r.app);
  }
  const outputs = collectOutputs(r);
  const installed = r.os === "macos" ? treeSize(r.app) : treeSize(r.paths.stage);
  return { outputs, installed };
}

function main(args) {
  const r = resolveRun(args);
  if (r.dryRun) {
    console.log(JSON.stringify(r.config, null, 2));
    return;
  }
  const { outputs, installed } = packageCef(r);
  const mib = (bytes) => `${(bytes / 2 ** 20).toFixed(1)} MiB`;
  for (const file of outputs) console.log(`cef-package: ${file} (${mib(statSync(file).size)})`);
  const what = r.os === "macos" ? "the .app" : "the staged files, without the executable";
  console.log(`cef-package: installed ${mib(installed)} (${what})`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`cef-package: ${error.message}`);
    process.exit(1);
  }
}
