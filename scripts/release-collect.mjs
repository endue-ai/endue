#!/usr/bin/env node
// Copy one target's bundles into the release folder under canonical names (ADR 0054):
// endue_<version>_<target><ext> from 0.4, each updater artifact with its .sig, the first-install image
// (.dmg) without. Tauri names its output after the product ("endue Desk"), with spaces, and so
// does cargo-packager for the CEF desk (scripts/cef-package.mjs, same folder layout); R2 keys and URLs
// should not have them. The two shells ship slightly different sets: the CEF desk adds an MSI (#46),
// which updates the desks installed from it (#47), and, with no .rpm in cargo-packager, drops the .rpm.
// `--installers` takes the first-install images only (the .dmg), which need no updater signature:
// what a GitHub Release a person published carries (release-macos.yml, ADR 0229).
// The CEF desk's updater packages come with the official apps that left the installer (ADR 0860):
// scripts/release-apps.mjs bakes them from git at HEAD into the same folder, with their list, so two
// targets built from one commit leave the same files. While every app is in the installer, none.
//   node scripts/release-collect.mjs --bundle <bundle folder> --version V
//     --target darwin-aarch64|darwin-x86_64|windows-x86_64|linux-x86_64 --out dist [--shell tauri|cef]
//     [--installers]
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { APPS_LIST, bakeRelease } from "./release-apps.mjs";
import { desktopPrefix } from "./release-assets.mjs";

/** What each OS's bundle folder holds: updater artifacts are signed, first-install images are not. */
export const KINDS = {
  darwin: [
    { folder: "macos", match: /\.app\.tar\.gz$/u, ext: ".app.tar.gz", signed: true },
    { folder: "dmg", match: /\.dmg$/u, ext: ".dmg", signed: false },
  ],
  windows: [
    { folder: "nsis", match: /-setup\.exe$/u, ext: "-setup.exe", signed: true },
    // The CEF desk installed from the MSI updates through it (#47), so it is signed too.
    { folder: "msi", match: /\.msi$/u, ext: ".msi", signed: true, shells: ["cef"] },
  ],
  linux: [
    { folder: "appimage", match: /\.AppImage$/u, ext: ".AppImage", signed: true },
    { folder: "deb", match: /\.deb$/u, ext: ".deb", signed: true },
    // RPM takes no hyphen in a version, so pre-releases (canary, beta) build no .rpm.
    {
      folder: "rpm",
      match: /\.rpm$/u,
      ext: ".rpm",
      signed: true,
      releasesOnly: true,
      shells: ["tauri"],
    },
  ],
};

export const TARGETS = ["darwin-aarch64", "darwin-x86_64", "windows-x86_64", "linux-x86_64"];
export const SHELLS = ["tauri", "cef"];

/**
 * Copy `target`'s bundles from `bundle` into `out`, and for the CEF desk's updates bake the official
 * apps (`apps`: bakeRelease's root and list, the checkout's own by default); answers the names written.
 */
export function collect({
  bundle,
  version,
  target,
  out,
  shell = "tauri",
  installers = false,
  apps = {},
}) {
  if (!TARGETS.includes(target)) throw new Error(`unknown target ${target}`);
  if (!SHELLS.includes(shell)) throw new Error(`unknown shell ${shell}`);
  const kinds = KINDS[target.split("-")[0]].filter((kind) => !installers || !kind.signed);
  if (kinds.length === 0)
    throw new Error(`${target} has no first-install image apart from its updater artifacts`);
  mkdirSync(out, { recursive: true });
  const written = [];
  const prefix = desktopPrefix(version);
  const preRelease = version.includes("-");
  for (const kind of kinds) {
    if (kind.releasesOnly && preRelease) continue;
    if (kind.shells && !kind.shells.includes(shell)) continue;
    const folder = join(bundle, kind.folder);
    const found = existsSync(folder)
      ? readdirSync(folder).filter((name) => kind.match.test(name))
      : [];
    if (found.length !== 1) {
      throw new Error(`expected one ${kind.ext} in ${folder}, found ${found.length}`);
    }
    const name = `${prefix}${target}${kind.ext}`;
    copyFileSync(join(folder, found[0]), join(out, name));
    written.push(name);
    if (kind.signed) {
      const signature = join(folder, `${found[0]}.sig`);
      if (!existsSync(signature)) throw new Error(`no signature beside ${join(folder, found[0])}`);
      copyFileSync(signature, join(out, `${name}.sig`));
      written.push(`${name}.sig`);
    }
  }
  if (shell === "cef" && !installers) {
    const baked = Object.entries(bakeRelease({ ...apps, out }));
    written.push(...baked.map(([id, entry]) => `${id}-${entry.sha256}.desk-app`));
    if (baked.length > 0) written.push(APPS_LIST);
  }
  return written;
}

function main(args) {
  const value = (name) => {
    const at = args.indexOf(name);
    if (at < 0 || args[at + 1] === undefined) throw new Error(`${name} is missing`);
    return args[at + 1];
  };
  const names = collect({
    bundle: value("--bundle"),
    version: value("--version"),
    target: value("--target"),
    out: value("--out"),
    shell: args.includes("--shell") ? value("--shell") : "tauri",
    installers: args.includes("--installers"),
  });
  for (const name of names) console.log(name);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`release-collect: ${error.message}`);
    process.exit(1);
  }
}
