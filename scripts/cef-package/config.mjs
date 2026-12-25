// The cargo-packager config for one target of the CEF desk (#46), as plain data: the shared part
// (desktop/desk/shell/packager/packager.json) with its relative paths made absolute, plus what each OS
// needs. Nothing here touches the disk, so `--dry-run` and the tests render it on any OS.
import { isAbsolute, join, resolve } from "node:path";
import { windowsRegistrations } from "../../desktop/desk/shell/packager/windows/registrations.mjs";
import { LICENCES as HEARING_LICENCES, hearingName } from "../eris-hearing/build.mjs";

export const ROOT = resolve(import.meta.dirname, "../..");
export const PACKAGER = join(ROOT, "desktop/desk/shell/packager");
/** The shell's binaries (desktop/desk/shell/Cargo.toml): the main one has the Tauri desk's name (#97). */
export const MAIN = "endue-desk";
export const HELPER = "endue-desk-helper";

/** The five helper apps CEF needs on macOS: name and identifier suffixes. Which entitlements each
 * one is signed with is scripts/cef-sign-macos.sh's to say. */
export const HELPERS = [
  { suffix: "", id: "" },
  { suffix: " (Alerts)", id: ".alerts" },
  { suffix: " (GPU)", id: ".gpu" },
  { suffix: " (App)", id: ".app" },
  { suffix: " (Renderer)", id: ".renderer" },
];

/** The formats each OS builds; the first-install images (.dmg, .msi) are not updater artifacts. */
export const FORMATS = {
  macos: ["app", "dmg"],
  windows: ["nsis", "wix"],
  linux: ["deb", "appimage"],
};

export function osOf(target) {
  if (target.endsWith("-apple-darwin")) return "macos";
  if (target.endsWith("-pc-windows-msvc")) return "windows";
  if (target.endsWith("-unknown-linux-gnu")) return "linux";
  throw new Error(`no CEF desk package for ${target}`);
}

/** "0.5.0" of "0.5.0-pre.212": what Apple's version keys take. */
export const numericVersion = (version) => {
  const m = /^(\d+\.\d+\.\d+)(?:[-+].*)?$/u.exec(version);
  if (!m) throw new Error(`${version} is not a version`);
  return m[1];
};

/** The helper app names and identifiers, as CEF looks for them beside the main executable. */
export const helperApps = (identifier) =>
  HELPERS.map((h) => ({
    ...h,
    name: `${MAIN} Helper${h.suffix}`,
    identifier: `${identifier}.helper${h.id}`,
  }));

/** `template` (desktop/desk/shell/packager/macos/helper.plist) for one helper. */
export function helperPlist(template, { name, identifier, version, minimum }) {
  const values = {
    EXECUTABLE: name,
    IDENTIFIER: identifier,
    VERSION: numericVersion(version),
    MINIMUM: minimum,
  };
  const out = template.replace(/@([A-Z]+)@/gu, (whole, key) => {
    if (!(key in values)) throw new Error(`helper.plist has an unknown placeholder ${whole}`);
    return escapeXml(values[key]);
  });
  return out;
}

const escapeXml = (text) =>
  String(text).replace(
    /[<>&"']/gu,
    (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c],
  );

/** packager.json's paths, relative to the packager folder, made absolute; its comments dropped. */
export function shared(base) {
  const abs = (path) => (isAbsolute(path) ? path : join(PACKAGER, path));
  const out = structuredClone(base);
  delete out.$comment;
  out.icons = (out.icons ?? []).map(abs);
  if (out.macos?.infoPlistPath) out.macos.infoPlistPath = abs(out.macos.infoPlistPath);
  if (out.deb?.desktopTemplate) out.deb.desktopTemplate = abs(out.deb.desktopTemplate);
  return out;
}

/** The notices of the crates and npm packages built into the app (package-cli-licenses/app.py). */
export const NOTICES = "THIRD-PARTY-NOTICES.txt";

/** The desk's licence, its dependencies' and CEF's (BSD-3 asks binaries to carry it), from `cefFiles`. */
export const licences = (pin, stage, cefFiles) => [
  { src: join(ROOT, "LICENSE"), target: "licenses/LICENSE" },
  { src: join(stage, NOTICES), target: `licenses/${NOTICES}` },
  ...pin.runtime.notices.map((name) => ({
    src: join(cefFiles, name),
    target: `licenses/CEF-${name}`,
  })),
];

/**
 * The built-in apps a package carries (#47): of `tracked` (the repository's files under
 * `apps/`, as `git ls-files` lists them), every file of a folder with an app.json, without its
 * tests, less the folders of `leftOut`. The shell installs them from `apps/` among its resources
 * when DESK_APP_DIRS is unset.
 */
export function appFiles(tracked, leftOut = []) {
  const apps = new Set(appFolders(tracked));
  for (const folder of leftOut) apps.delete(folder);
  return tracked.filter((path) => {
    const [top, id, ...rest] = path.split("/");
    return top === "apps" && apps.has(id) && rest.length > 0 && !rest.includes("tests");
  });
}

/** The folders of `tracked` with an app.json under `apps/`. */
export const appFolders = (tracked) =>
  tracked.map((path) => /^apps\/([^/]+)\/app\.json$/u.exec(path)?.[1]).filter(Boolean);

/** The CEF files a Windows or Linux build carries beside its executable. */
export const runtimeResources = (pin, os, cefFiles) =>
  pin.runtime[os].map((name) => {
    const clean = name.replace(/\/$/u, "");
    return { src: join(cefFiles, clean), target: clean };
  });

/**
 * The whole config for `target`. `paths`: `binaries` (the cargo build's folder), `out`, `stage`
 * (where the helpers, the CEF copies, the built-in apps, the Linux launcher and, off macOS,
 * `eris-hearing` were put), `cef` (the CEF folder), `dist` (the built shell).
 */
export function packagerConfig({ base, pin, target, version, paths, signCommand }) {
  const os = osOf(target);
  const config = {
    // Named, or cargo-packager 0.11.8 looks for a Cargo.toml by entering the config file as a folder.
    name: "desk-shell",
    ...shared(base),
    version,
    targetTriple: target,
    outDir: paths.out,
    formats: FORMATS[os],
    binaries: [{ path: MAIN, main: true }],
    binariesDir: os === "linux" ? join(paths.stage, "bin") : paths.binaries,
  };
  // The built-in apps sit beside the shell, where the desk looks when DESK_APP_DIRS is unset.
  const cli = os === "windows" ? ["endue.exe", "desk.exe"] : ["endue", "desk"];
  const activate = os === "windows" ? "activate.ps1" : "activate";
  const runtime = [
    ...cli.map((name) => ({ src: join(paths.binaries, name), target: `cli/${name}` })),
    { src: join(PACKAGER, "cli", activate), target: `cli/${activate}` },
    { src: paths.dist, target: "shell" },
    { src: join(paths.stage, "apps"), target: "apps" },
  ];
  if (os === "macos") {
    const helpers = helperApps(config.identifier).map((h) =>
      join(paths.stage, "helpers", `${h.name}.app`),
    );
    config.macos = {
      ...config.macos,
      frameworks: [join(paths.cef, "Chromium Embedded Framework.framework"), ...helpers],
    };
    config.resources = [
      ...runtime,
      { src: join(paths.stage, "install-endue"), target: "install-endue" },
      { src: join(paths.stage, "eris-voice"), target: "eris-voice" },
      { src: join(paths.stage, "eris-voice-licenses.txt"), target: "licenses/eris-voice.txt" },
      ...licences(pin, paths.stage, paths.cef),
    ];
  } else {
    const cefFiles = join(paths.stage, "cef");
    const hearing = hearingName(os);
    config.resources = [
      ...runtimeResources(pin, os, cefFiles),
      ...runtime,
      // Eris's hearing beside the executable, where desk-sys's recogniser looks (ADR 0546).
      { src: join(paths.stage, hearing), target: hearing },
      ...licences(pin, paths.stage, cefFiles),
      { src: join(paths.stage, HEARING_LICENCES), target: "licenses/eris-hearing.txt" },
    ];
    if (os === "linux") {
      // The real executable lives in /usr/lib/endue-desk beside libcef.so; /usr/bin has the launcher,
      // where a Tauri desk that installed this .deb as its update restarts (#47).
      config.resources.unshift({ src: join(paths.binaries, MAIN), target: MAIN });
    }
    if (os === "windows") {
      // The endue:// scheme and "Open with" entries that never take an extension's default (#310).
      const { nsis, wix } = windowsRegistrations(PACKAGER);
      config.nsis = { ...config.nsis, ...nsis, template: join(paths.stage, "installer.nsi") };
      config.wix = { ...config.wix, ...wix, template: join(paths.stage, "main.wxs") };
      if (signCommand) config.windows = { ...config.windows, signCommand };
    }
  }
  return config;
}

/** Where each of cargo-packager's outputs goes in the bundle folder release-collect reads. */
export function bundleFolder(name) {
  const rules = [
    [/\.app\.tar\.gz$/u, "macos"],
    [/\.dmg$/u, "dmg"],
    [/-setup\.exe$/u, "nsis"],
    [/\.msi$/u, "msi"],
    [/\.AppImage$/u, "appimage"],
    [/\.deb$/u, "deb"],
  ];
  return rules.find(([pattern]) => pattern.test(name))?.[1];
}
