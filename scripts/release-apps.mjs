#!/usr/bin/env node
// release-apps: the official apps (scripts/release-apps.json, ADR 0860) as .desk-app bundles for a
// release. `bake` reads each listed app from git at HEAD, never from the working tree, so one commit
// gives the same bytes on every runner, and writes `<id>-<sha256>.desk-app` (specs/market/v0
// OfficialBundle, ADR 0861: up to 2,000 files) per app, refusing an app with more; it prints the
// specs/update/v0 ReleaseApp entries keyed by id, the url left for the publishing step. `verify`
// checks a folder of bundles: names, digests, ids, OfficialBundle.
// A release bakes only the apps that left the installer (`installer: false` in the list) and
// writes the list beside them (official-apps.json): scripts/release-collect.mjs does that for the
// CEF desk's packages, and release.json lists them (scripts/release-manifest.mjs). Once an app has
// left, the list names `carryFrom`, the lowest version that carries official apps over an update; the
// bake writes it beside the bundles and release.json's minFrom is floored at it. Node 22.
//
//   node scripts/release-apps.mjs bake --out <dir> [--release]
//   node scripts/release-apps.mjs verify <dir>

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import { appFiles } from "./cef-package/config.mjs";
import { APP_FOLDERS, loadSchemas, ROOT } from "./codegen/load.mjs";
import { APPS_LIST, appKind } from "./release-manifest.mjs";
import { carryFromProblem } from "./release-min-from.mjs";

export { APPS_LIST };

export const LIST = join(ROOT, "scripts/release-apps.json");
/** specs/market/v0 OfficialBundle: a .desk-app is 16 MiB at most, as the desk reads it. */
export const BUNDLE_MAX = 16 << 20;
export const FORMAT = "desk-app/1";
/** specs/update/v0 ReleaseAppId: the desk's own names only. */
const ID = /^(endue|desk)\.[a-z0-9][a-z0-9.-]*$/u;
const GROUP = /^[a-z][a-z0-9-]*$/u;
const BUNDLE_NAME = /^(.+)-([0-9a-f]{64})\.desk-app$/u;

/**
 * The official list: `{ id, folder, groups, installer }` per app. `installer` says whether the
 * desk's packages still carry the app: true unless the list says false.
 */
export function readList(file = LIST) {
  return JSON.parse(readFileSync(file, "utf8")).apps.map((app) => ({
    id: app.id,
    folder: app.folder,
    groups: app.groups ?? [],
    installer: "installer" in app ? app.installer : true,
  }));
}

/** The list's `carryFrom`: the lowest version that carries official apps over an update, if any. */
export function readCarryFrom(file = LIST) {
  return JSON.parse(readFileSync(file, "utf8")).carryFrom;
}

/** Why `carryFrom` does not fit `list`: it is needed once an app has left the installer. */
function carryProblems(list, carryFrom) {
  if (carryFrom !== undefined) return [carryFromProblem(carryFrom)].filter(Boolean);
  const left = list.filter((app) => app.installer === false).map((app) => app.id);
  return left.length > 0 ? [`${left.join(", ")} left the installer but carryFrom is not set`] : [];
}

/** The list's own check: throws with every problem of `list` and its `carryFrom`. */
export function checkList(list, carryFrom) {
  const problems = [...listProblems(list), ...carryProblems(list, carryFrom)];
  if (problems.length > 0) throw new Error(`the official list:\n  ${problems.join("\n  ")}`);
}

/** Why `list` is not a list of official apps, one line each. */
function listProblems(list) {
  const problems = [];
  const seen = new Set();
  const folders = new Set();
  for (const { id, folder, groups, installer = true } of list) {
    if (typeof id !== "string" || !ID.test(id))
      problems.push(`${id} is not an official id (endue. or desk.)`);
    if (seen.has(id)) problems.push(`${id} is listed twice`);
    seen.add(id);
    if (typeof folder !== "string" || !/^[a-z0-9][a-z0-9._-]*$/u.test(folder))
      problems.push(`${id}: ${folder} is not a folder name under apps/`);
    else if (folders.has(folder)) problems.push(`${id}: apps/${folder} is listed twice`);
    folders.add(folder);
    for (const group of groups)
      if (typeof group !== "string" || !GROUP.test(group) || group.length > 32)
        problems.push(`${id}: ${group} is not a group name`);
    if (new Set(groups).size !== groups.length) problems.push(`${id}: a group is listed twice`);
    if (typeof installer !== "boolean")
      problems.push(`${id}: installer is ${JSON.stringify(installer)}, not true or false`);
  }
  return problems;
}

function git(root, args, input) {
  const r = spawnSync("git", args, { cwd: root, input, maxBuffer: 1 << 30 });
  if (r.status !== 0)
    throw new Error(`git ${args.join(" ")}: ${r.stderr?.toString().trim() || r.error}`);
  return r.stdout;
}

/** What HEAD holds under `apps/`: path → { mode, type, oid }. */
function headTree(root) {
  const out = git(root, ["ls-tree", "-r", "-z", "--full-tree", "HEAD", "--", "apps"]);
  const tree = new Map();
  for (const line of out.toString("utf8").split("\0").filter(Boolean)) {
    const tab = line.indexOf("\t");
    const [mode, type, oid] = line.slice(0, tab).split(" ");
    tree.set(line.slice(tab + 1), { mode, type, oid });
  }
  return tree;
}

/** The blobs `oids` name, read in one `git cat-file --batch`: oid → bytes. */
function readBlobs(root, oids) {
  const unique = [...new Set(oids)];
  const blobs = new Map();
  if (unique.length === 0) return blobs;
  const out = git(root, ["cat-file", "--batch"], `${unique.join("\n")}\n`);
  let at = 0;
  for (const oid of unique) {
    const end = out.indexOf(10, at);
    const [got, type, size] = out.subarray(at, end).toString("utf8").split(" ");
    if (got !== oid || type !== "blob") throw new Error(`git cat-file: ${oid} is not a blob`);
    const start = end + 1;
    blobs.set(oid, out.subarray(start, start + Number(size)));
    at = start + Number(size) + 1;
  }
  return blobs;
}

/** A path with a part that starts with a dot (.gitignore, .gitattributes): a bundle has none. */
const dotted = (path) => path.split("/").some((part) => part.startsWith("."));

/**
 * One app's bundle as HEAD holds it: its manifest and the files a package carries for it
 * (`appFiles`: without tests/), less app.json and dot files, keys in one order.
 */
function appBundle({ id, folder }, tree, root) {
  const prefix = `apps/${folder}/`;
  const paths = [...tree.keys()].filter((path) => path.startsWith(prefix));
  for (const path of paths) {
    const { mode, type } = tree.get(path);
    if (mode === "120000") throw new Error(`${path} is a symbolic link: ${id} cannot be baked`);
    if (type === "commit") throw new Error(`${path} is a submodule: ${id} cannot be baked`);
    if (type !== "blob") throw new Error(`${path} is a ${type}: ${id} cannot be baked`);
  }
  const manifestPath = `${prefix}app.json`;
  if (!tree.has(manifestPath)) throw new Error(`${id}: ${manifestPath} is not in HEAD`);
  const chosen = appFiles(paths)
    .filter((path) => path !== manifestPath && !dotted(path.slice(prefix.length)))
    .sort();
  const blobs = readBlobs(
    root,
    [manifestPath, ...chosen].map((path) => tree.get(path).oid),
  );
  const manifest = JSON.parse(blobs.get(tree.get(manifestPath).oid).toString("utf8"));
  if (manifest.id !== id) throw new Error(`${manifestPath} names ${manifest.id}, not ${id}`);
  const files = {};
  for (const path of chosen)
    files[path.slice(prefix.length)] = blobs.get(tree.get(path).oid).toString("base64");
  return { format: FORMAT, manifest, files };
}

/** A bundle's bytes: its keys in one order. */
const bundleBytes = ({ manifest, files }) =>
  Buffer.from(JSON.stringify({ format: FORMAT, manifest, files }), "utf8");

/** Write a file whole or not at all. */
function writeWhole(path, bytes) {
  writeFileSync(`${path}.part`, bytes);
  renameSync(`${path}.part`, path);
}

/**
 * Write `bundle` ({ manifest, files }) into `out` as `<id>-<sha256>.desk-app`. Returns its id, file
 * name and ReleaseApp entry without the url.
 */
export function writeBundle(out, bundle, groups = []) {
  const { manifest } = bundle;
  const bytes = bundleBytes(bundle);
  const digest = sha256(bytes);
  const name = `${manifest.id}-${digest}.desk-app`;
  writeWhole(join(out, name), bytes);
  const entry = {
    version: manifest.version,
    kind: appKind(manifest.kind),
    name: manifest.name,
    sha256: digest,
    size: bytes.length,
    permissions: manifest.permissions ?? [],
    groups,
  };
  return { id: manifest.id, name, entry };
}

/**
 * Write the bake's list (APPS_LIST) of `baked` (writeBundle's answers) and `carryFrom`, when there is
 * one, into `out`; returns them.
 */
export function writeList(out, baked, carryFrom) {
  const apps = Object.fromEntries(baked.map(({ id, entry }) => [id, entry]));
  const list = carryFrom ? { carryFrom, apps } : { apps };
  writeWhole(join(out, APPS_LIST), `${JSON.stringify(list, null, 2)}\n`);
  return baked;
}

/** Bake every app of `list` into `out`, sorted by id; nothing is written if one fails. */
function bakeAll({ root, list, out }) {
  const problems = listProblems(list);
  if (problems.length > 0) throw new Error(`the official list:\n  ${problems.join("\n  ")}`);
  const tree = headTree(root);
  const baked = [];
  for (const app of list) {
    const bundle = appBundle(app, tree, root);
    const size = bundleBytes(bundle).length;
    if (size > BUNDLE_MAX)
      throw new Error(`${app.id} is ${size} bytes, over the ${BUNDLE_MAX} a bundle may be`);
    const count = Object.keys(bundle.files).length;
    const { filesMax } = officialBundle();
    if (count > filesMax)
      throw new Error(`${app.id} holds ${count} files, over the ${filesMax} an OfficialBundle may`);
    baked.push({ app, bundle });
  }
  mkdirSync(out, { recursive: true });
  return baked
    .sort((a, b) => (a.app.id < b.app.id ? -1 : 1))
    .map(({ app, bundle }) => writeBundle(out, bundle, app.groups));
}

const byId = (baked) => Object.fromEntries(baked.map(({ id, entry }) => [id, entry]));

/**
 * Bake every app of `list` from git at HEAD in `root` into `out`. Returns the ReleaseApp entries
 * keyed by id, sorted, without their url.
 */
export function bake({ root = ROOT, list = readList(), out }) {
  return byId(bakeAll({ root, list, out }));
}

/**
 * A release's bake: only the apps of `list` that left the installer, with the list and `carryFrom`
 * beside them (APPS_LIST). While every app is still in the installer it writes nothing and reads no
 * git. Without `list` it takes the repository's list and its carryFrom.
 */
export function bakeRelease({ root = ROOT, out, ...given }) {
  const { list, carryFrom } = given.list ? given : { list: readList(), carryFrom: readCarryFrom() };
  checkList(list, carryFrom);
  const leaving = list.filter((app) => app.installer === false);
  if (leaving.length === 0) return {};
  return byId(writeList(out, bakeAll({ root, list: leaving, out }), carryFrom));
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

const MARKET = "https://endue.ai/specs/market/v0/market.schema.json";
let official;
/**
 * specs/market/v0 OfficialBundle, read once: its validator and `filesMax`, the files it may hold
 * (its `files.maxProperties`), so the bake's limit is the one the desk reads a bundle with.
 */
function officialBundle() {
  if (!official) {
    const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
    const docs = APP_FOLDERS.flatMap((folder) => loadSchemas(ROOT, folder));
    for (const doc of docs) ajv.addSchema(doc);
    const shape = docs.find((doc) => doc.$id === MARKET)?.$defs?.OfficialBundle;
    const filesMax = shape?.properties?.files?.maxProperties;
    if (!Number.isInteger(filesMax))
      throw new Error("specs/market/v0 names no OfficialBundle with a files.maxProperties");
    official = { validate: ajv.getSchema(`${MARKET}#/$defs/OfficialBundle`), filesMax };
  }
  return official;
}

/** Why the bundle file `name` with `bytes` is not one `bake` writes, one line each. */
function bundleProblems(name, bytes) {
  const named = BUNDLE_NAME.exec(name);
  if (!named) return [`${name} is not named <id>-<sha256>.desk-app`];
  const problems = [];
  if (sha256(bytes) !== named[2]) problems.push(`${name} does not match its digest`);
  if (bytes.length > BUNDLE_MAX) problems.push(`${name} is ${bytes.length} bytes, over the limit`);
  let bundle;
  try {
    bundle = JSON.parse(bytes.toString("utf8"));
  } catch (e) {
    return [...problems, `${name} is not an OfficialBundle: ${e.message}`];
  }
  const { validate } = officialBundle();
  if (!validate(bundle)) {
    const why = validate.errors.slice(0, 5).map((e) => `${e.instancePath || "/"} ${e.message}`);
    return [...problems, `${name} is not an OfficialBundle: ${why.join("; ")}`];
  }
  if (bundle.manifest.id !== named[1])
    problems.push(`${name} is named ${named[1]} but holds ${bundle.manifest.id}`);
  return problems;
}

/** Check every .desk-app in `dir`; returns their ids, sorted, or throws with every problem. */
export function verify(dir) {
  const names = readdirSync(dir)
    .filter((name) => name.endsWith(".desk-app"))
    .sort();
  const problems = [];
  const ids = new Map();
  for (const name of names) {
    problems.push(...bundleProblems(name, readFileSync(join(dir, name))));
    const id = BUNDLE_NAME.exec(name)?.[1];
    if (id) ids.set(id, [...(ids.get(id) ?? []), name]);
  }
  for (const [id, files] of ids)
    if (files.length > 1) problems.push(`${id} is there twice: ${files.join(", ")}`);
  if (names.length === 0) problems.push(`${dir} holds no .desk-app`);
  if (problems.length > 0) throw new Error(`${dir}:\n  ${problems.join("\n  ")}`);
  return [...ids.keys()].sort();
}

function main(argv) {
  const [command, ...rest] = argv;
  if (command === "bake") {
    const at = rest.indexOf("--out");
    const out = at >= 0 ? rest[at + 1] : undefined;
    if (!out) throw new Error("usage: release-apps.mjs bake --out <dir> [--release]");
    const entries = rest.includes("--release") ? bakeRelease({ out }) : bake({ out });
    process.stdout.write(`${JSON.stringify(entries, null, 2)}\n`);
  } else if (command === "verify" && rest[0]) {
    const ids = verify(rest[0]);
    process.stdout.write(`${ids.length} bundles: ${ids.join(", ")}\n`);
  } else {
    throw new Error("usage: release-apps.mjs bake --out <dir> [--release] | verify <dir>");
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`release-apps: ${e.message}\n`);
    process.exit(1);
  }
}
