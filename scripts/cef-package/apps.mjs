// The built-in apps a CEF desk package carries (#47): what git tracks under `apps/`, without tests,
// less, in a release's package only, the apps the official list (scripts/release-apps.json, ADR 0860)
// takes out of the installer. The release's bake reads the same list at the same commit, so an app
// ships either in the package or as a bundle on the release, never both and never neither. A package
// that is no release (the recipe's 0.0.0, a version with build metadata) has no signed list to offer
// those apps, so it carries every one (ADR 0962).
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkList, readCarryFrom, readList } from "../release-apps.mjs";
import { appFiles, appFolders, ROOT } from "./config.mjs";

/**
 * The folders of `root`'s official list whose app left the installer, after the list's own check.
 * Throws for a folder that is not an app git tracks in `tracked`: a typo must not ship the app.
 */
export function leftOutFolders(root, tracked) {
  const file = join(root, "scripts/release-apps.json");
  const list = readList(file);
  checkList(list, readCarryFrom(file));
  const apps = new Set(appFolders(tracked));
  const left = list.filter((app) => app.installer === false).map((app) => app.folder);
  const missing = left.filter((folder) => !apps.has(folder));
  if (missing.length > 0)
    throw new Error(
      `the official list takes out ${missing.map((f) => `apps/${f}`).join(", ")}, which git does not track with an app.json`,
    );
  return left;
}

/** A version a release can have: a SemVer with no build metadata, other than the recipe's 0.0.0. */
const RELEASE_VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;

/**
 * Whether a package of `version` leaves out the apps the official list takes out of the installer:
 * only a release's, whose own signed list offers them (ADR 0962). Anything else, or no version, is
 * the safe side and carries every app.
 */
export function leavesAppsOut(version) {
  return typeof version === "string" && version !== "0.0.0" && RELEASE_VERSION.test(version);
}

/**
 * A copy of the built-in apps a package of `version` carries into `stage`/apps; answers the file
 * count. The list is checked either way, so a typo stops a local package as it stops a release.
 */
export function stageApps(stage, root = ROOT, { version } = {}) {
  const listed = spawnSync("git", ["ls-files", "-z", "--", "apps"], {
    cwd: root,
    encoding: "utf8",
  });
  if (listed.status !== 0) throw new Error(`git ls-files apps: ${listed.stderr || listed.error}`);
  const tracked = listed.stdout.split("\0").filter(Boolean);
  const left = leftOutFolders(root, tracked);
  const files = appFiles(tracked, leavesAppsOut(version) ? left : []);
  if (files.length === 0) throw new Error("no built-in apps to package");
  const into = join(stage, "apps");
  rmSync(into, { recursive: true, force: true });
  for (const file of files) {
    const to = join(stage, file);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(join(root, file), to);
  }
  return files.length;
}
