#!/usr/bin/env node
// Whether a release may leave official apps out of its installer (ADR 0860). A new desk downloads
// those apps from the tag's GitHub release files (github-upgrade-path.mjs), so a release that leaves
// any out stops while those files cannot be read without credentials: a private repository. The run's
// own GitHub event says whether the repository is private; without one, an anonymous request to the
// repository's page answers. release-version.mjs --final (release-final) and release-assets.mjs
// version (release-macos) call guardRelease before anything is built; it acts only in GitHub Actions.
//   node scripts/release-reach.mjs      the same check, for a run that wants it on its own
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The official list (release-apps.mjs reads it whole; this needs only who left the installer). */
const LIST = fileURLToPath(new URL("./release-apps.json", import.meta.url));

/** How many ids the message names before it counts the rest. */
const NAMED = 5;

/**
 * The ids of the apps `list` leaves out of the installer: those it says `installer: false` for, as
 * release-apps.mjs reads the list (true unless it says false).
 */
export function leftOut(list) {
  return list.filter((app) => app.installer === false).map((app) => app.id);
}

/** The HTTP status of an anonymous request for `url`, links not followed. */
async function anonymous(url) {
  const response = await fetch(url, { method: "HEAD", redirect: "manual" });
  return response.status;
}

/**
 * Whether `repository`'s release files can be read without credentials: what the run's `event`
 * says of that repository, else the anonymous answer of its page, found or moved for yes and not
 * found for no. Any other answer throws: it tells neither.
 */
export async function readable(repository, { event, request = anonymous } = {}) {
  const own = event?.repository;
  const same = String(own?.full_name ?? "").toLowerCase() === repository.toLowerCase();
  if (same && typeof own.private === "boolean") return !own.private;
  const status = await request(`https://github.com/${repository}`);
  if (status >= 200 && status < 400) return true;
  if (status === 404) return false;
  throw new Error(`GitHub answered ${status} for ${repository}, which tells neither`);
}

const WAYS = (count) =>
  `To go on, either make the release files readable without credentials (the repository public), or put ${count === 1 ? "this app" : `these ${count} apps`} back into the installer for this release: "installer": true for each in scripts/release-apps.json.`;

/** The apps named, a few by id and the rest counted. */
function named(ids) {
  const shown = ids.slice(0, NAMED).join(", ");
  return ids.length > NAMED ? `${shown} and ${ids.length - NAMED} more` : shown;
}

/** Why a release that leaves `ids` out stops while `repository`'s files are private. */
export function stopMessage(repository, ids) {
  const count = ids.length;
  return `This release stops before it builds. It leaves ${count} official app${count === 1 ? "" : "s"} out of the installer (${named(ids)}), and a new desk downloads ${count === 1 ? "it" : "them"} from this release's files on GitHub. Those files cannot be read without credentials while ${repository} is private, so a new desk would start without ${count === 1 ? "it" : "them"}. ${WAYS(count)}`;
}

/** Throw what to do when a release of `repository` leaves apps of `list` out and nobody could read them. */
export async function checkReach({ repository, list, event, request }) {
  const ids = leftOut(list);
  if (ids.length === 0) return;
  let open;
  try {
    open = await readable(repository, { event, request });
  } catch (error) {
    throw new Error(
      `This release stops before it builds. It leaves ${ids.length} official app${ids.length === 1 ? "" : "s"} out of the installer (${named(ids)}), and it could not tell whether this release's files on GitHub can be read without credentials: ${error.message}. ${WAYS(ids.length)} Or run it again once GitHub answers.`,
    );
  }
  if (!open) throw new Error(stopMessage(repository, ids));
}

/**
 * The check as a release runs it: in GitHub Actions, for the repository the run belongs to, with the
 * list in this checkout and the run's event. Outside Actions it does nothing.
 */
export async function guardRelease(env = process.env, request = undefined) {
  if (env.GITHUB_ACTIONS !== "true" || !env.GITHUB_REPOSITORY) return;
  // Read here, not through release-apps.mjs: that reaches release-version.mjs, which calls this.
  const list = JSON.parse(readFileSync(LIST, "utf8")).apps;
  const event = env.GITHUB_EVENT_PATH
    ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"))
    : undefined;
  await checkReach({ repository: env.GITHUB_REPOSITORY, list, event, request });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await guardRelease();
  } catch (error) {
    console.error(`release-reach: ${error.message}`);
    process.exit(1);
  }
}
